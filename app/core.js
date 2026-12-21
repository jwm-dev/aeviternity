// Core mathematical, PRNG, cosmology, and provenance primitives for Aeviternity 5.
const SCHEMA = 'aevum/5';
const TAU = Math.PI * 2;
const Myr = 1e6;
const Gyr = 1e9;
const GRID_W = 96;
const GRID_H = 64;
const C_KM_S = 299792.458;
const MPC_TO_KM = 3.085677581491367e19;
const SEC_PER_YR = 31557600;
const GLY_TO_MPC = 306.6013937855506; // 1 Gly / 1 Mpc

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, u) => a + (b - a) * u;
const geo = (a, b, u) => a * (b / a) ** clamp(u, 0, 1);
const smooth = (a, b, v) => {
  const x = clamp((v - a) / Math.max(1e-9, b - a));
  return x * x * (3 - 2 * x);
};

// Keyed deterministic 32-bit hash -> [0, 1). Independent of call order and camera.
function rand(a = 0, b = 0, c = 0, d = 0, e = 0) {
  let h =
    Math.imul((a | 0) + 1023, 0x9e3779b1) ^
    Math.imul((b | 0) + 421, 0x85ebca6b) ^
    Math.imul((c | 0) + 51, 0xc2b2ae35) ^
    Math.imul((d | 0) + 7, 0x27d4eb2d) ^
    Math.imul((e | 0) + 193, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Flat Lambda-CDM cosmological model (Planck 2018 reference parameters).
// H0 = 67.4 km/s/Mpc, Omega_m = 0.315, Omega_r = 0.000092 (early radiation),
// Omega_L = 1 - Omega_m - Omega_r. Late-time photon quadrature uses Omega_r = 0

const OMEGA_M = 0.315;
const OMEGA_R = 0.000092;
const OMEGA_L = 1 - OMEGA_M - OMEGA_R;
const OMEGA_L_LATE = 1 - OMEGA_M;
const H0_YR = (67.4 * SEC_PER_YR) / MPC_TO_KM; // yr^-1
const H_INV_GLY = C_KM_S / 67.4 / GLY_TO_MPC; // c/H0 in Gly (~14.509 Gly)

const EXP_TABLE = (() => {
  const rows = [];
  let age = 0;
  const du = 0.004;
  for (let k = 0; k <= 8000; k++) {
    const u = (k - 8000) * du;
    const a = Math.exp(u);
    const aMid = Math.exp(u - du / 2);
    const H = H0_YR * Math.sqrt(OMEGA_R / aMid ** 4 + OMEGA_M / aMid ** 3 + OMEGA_L);
    if (k > 0) age += du / H;
    const z = 1 / a - 1;
    const sfr = ((0.015 * (1 + z) ** 2.7) / (1 + ((1 + z) / 2.9) ** 5.6)) * clamp((25 - z) / 17);
    rows.push({ age, a, z, Tcmb: 2.7255 / a, sfr, H });
  }
  return rows;
})();

const COSMIC_NOW = EXP_TABLE[EXP_TABLE.length - 1].age; // ~13.79 Gyr

function sampleCosmos(tYears) {
  const eff = Math.max(0, tYears);
  let base;
  if (eff >= COSMIC_NOW) {
    const last = EXP_TABLE[EXP_TABLE.length - 1];
    const extra = eff - COSMIC_NOW;
    // Exact late-time flat LCDM scale factor via sinh^(2/3)
    const sNow = Math.sqrt(OMEGA_L / OMEGA_M);
    const theta0 = Math.asinh(sNow);
    const hInf = H0_YR * Math.sqrt(OMEGA_L);
    const a = (OMEGA_M / OMEGA_L) ** (1 / 3) * Math.sinh(theta0 + 1.5 * hInf * extra) ** (2 / 3);
    const H = H0_YR * Math.sqrt(OMEGA_M / a ** 3 + OMEGA_L);
    const z = Math.max(-0.9999, 1 / a - 1);
    base = {
      a,
      z,
      Tcmb: 2.7255 / a,
      H,
      sfr: last.sfr * Math.exp(-extra / 8e9),
    };
  } else {
    let lo = 0;
    let hi = EXP_TABLE.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (EXP_TABLE[mid].age > eff) hi = mid;
      else lo = mid;
    }
    const f = clamp((eff - EXP_TABLE[lo].age) / Math.max(1e-40, EXP_TABLE[hi].age - EXP_TABLE[lo].age));
    const A = EXP_TABLE[lo];
    const B = EXP_TABLE[hi];
    base = {
      a: lerp(A.a, B.a, f),
      z: lerp(A.z, B.z, f),
      Tcmb: lerp(A.Tcmb, B.Tcmb, f),
      H: lerp(A.H, B.H, f),
      sfr: lerp(A.sfr, B.sfr, f),
    };
  }
  // Early-universe phase markers (explicitly labeled theoretical reconstruction
  // before nucleosynthesis because constant-Omega_r extrapolation is approximate).
  let era = 'late';
  let theoretical = false;
  if (eff * SEC_PER_YR < 1e-5) {
    era = 'symmetry';
    theoretical = true;
  } else if (eff * SEC_PER_YR < 120) {
    era = 'confinement';
    theoretical = true;
  } else if (eff < 380000 && base.Tcmb > 3000) {
    era = eff * SEC_PER_YR < 1200 ? 'nucleosynthesis' : 'plasma';
    theoretical = eff < 1;
  } else if (eff < 100 * Myr) {
    era = 'dark_ages';
  }
  return { ...base, era, theoretical };
}

// Late-time flat LCDM scale factor a(t) measured relative to a=1 at t=COSMIC_NOW.
function scaleFactorLate(tYears) {
  const dt = tYears - COSMIC_NOW;
  const s0 = Math.sqrt(OMEGA_L_LATE / OMEGA_M);
  const theta = Math.max(1e-6, Math.asinh(s0) + 1.5 * H0_YR * Math.sqrt(OMEGA_L_LATE) * dt);
  return (OMEGA_M / OMEGA_L_LATE) ** (1 / 3) * Math.sinh(theta) ** (2 / 3);
}

// Numerical quadrature of int_{tStart}^{tEnd} c dt / a(t) in Gly.
function comovingPhotonDistance(tStart, tEnd, steps = 256) {
  if (tEnd <= tStart) return 0;
  const n = Math.max(16, steps & ~1);
  const h = (tEnd - tStart) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const t = tStart + i * h;
    const a = t >= COSMIC_NOW * 0.1 ? scaleFactorLate(t) : Math.max(1e-4, sampleCosmos(t).a);
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += w / a;
  }
  // c = 1 ly/yr = 1e-9 Gly/yr
  return ((h / 3) * sum) / Gyr;
}

// Remaining future comoving event horizon from tStart to infinity (in Gly).
// Integrates c/H0 * da / (a^2 * sqrt(Omega_m / a^3 + Omega_L)) from a(tStart) to inf.
function comovingHorizonFrom(tStart = COSMIC_NOW) {
  const a0 = tStart >= COSMIC_NOW * 0.1 ? scaleFactorLate(tStart) : Math.max(1e-4, sampleCosmos(tStart).a);
  // Substitute v = 1/a -> integral_{0}^{1/a0} (c/H0) dv / sqrt(Omega_m * v^3 + Omega_L)
  const vMax = 1 / a0;
  const n = 512;
  const h = vMax / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const v = i * h;
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += w / Math.sqrt(OMEGA_M * v * v * v + OMEGA_L_LATE);
  }
  return (h / 3) * sum * H_INV_GLY;
}

// Solve arrival time (in cosmic years) for a signal traveling at c across distGly.
// Returns null if beyond the future comoving event horizon.
function photonArrivalTime(tEmit, distGly) {
  const horizon = comovingHorizonFrom(tEmit);
  if (distGly >= horizon - 1e-4) return null;
  let lo = tEmit;
  let hi = tEmit + Math.max(distGly * Gyr * 0.5, 1e9);
  while (comovingPhotonDistance(tEmit, hi, 128) < distGly && hi < tEmit + 2e12) {
    hi = tEmit + (hi - tEmit) * 2.1;
  }
  if (comovingPhotonDistance(tEmit, hi, 128) < distGly) return null;
  for (let k = 0; k < 48; k++) {
    const mid = 0.5 * (lo + hi);
    if (comovingPhotonDistance(tEmit, mid, 96) >= distGly) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

function roundTripAnalysis(tEmit, distGly, processingYears = 0) {
  const horizonGly = comovingHorizonFrom(tEmit);
  const arriveAt = photonArrivalTime(tEmit, distGly);
  const replyAt = arriveAt !== null ? photonArrivalTime(arriveAt + processingYears, distGly) : null;
  return {
    tEmit,
    distGly,
    horizonGly,
    canArrive: arriveAt !== null,
    canReturn: replyAt !== null,
    arriveAt,
    outboundYears: arriveAt !== null ? arriveAt - tEmit : null,
    replyAt,
    roundTripYears: replyAt !== null ? replyAt - tEmit : null,
  };
}

// Provenance event logger with separate material, information, and trigger edges.
function recordEvent(s, kind, title, detail, subject = 'sky', opts = {}) {
  const basis =
    opts.basis ||
    (['birth', 'symmetry', 'confinement', 'nucleosynthesis', 'clear'].includes(kind)
      ? 'Expansion approximation'
      : ['change', 'fork'].includes(kind)
        ? 'Intervention'
        : ['life', 'collective', 'forest', 'sense', 'village'].includes(kind)
          ? 'Conditional hypothesis'
          : [
                'agent_plan',
                'false_alarm',
                'machine',
                'self_model',
                'copy',
                'diverge',
                'collector',
                'transmission',
                'one_way',
                'reply',
                'mantle_feedback',
              ].includes(kind)
            ? 'Simulated model'
            : 'Simulated observation');
  const e = {
    id: s.events.length + 1,
    kind,
    title,
    detail,
    subject,
    parent: opts.parent ?? null,
    materialFrom: opts.materialFrom ?? null,
    infoFrom: opts.infoFrom ?? null,
    scale: opts.scale || 'cosmic',
    region: opts.region ?? null,
    worldId: opts.worldId ?? null,
    basis,
    year: s.year,
    offsetSec: opts.offsetSec || 0,
    tick: s.tick,
    silent: Boolean(opts.silent),
  };
  s.events.push(e);
  return e.id;
}

const firstEvent = (s, kind, worldId) =>
  s.events.find((e) => e.kind === kind && (worldId == null || e.worldId === worldId));
function onceEvent(s, kind, title, detail, subject, opts) {
  return firstEvent(s, kind, opts?.worldId)?.id || recordEvent(s, kind, title, detail, subject, opts);
}

// Distance helper
const dist2 = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const gridPos = (i) => [i % GRID_W, Math.floor(i / GRID_W)];
const gridDist = (a, b) => {
  const [x, y] = gridPos(a);
  const [u, v] = gridPos(b);
  return Math.hypot(x - u, y - v);
};

function formatAge(y) {
  if (!Number.isFinite(y) || y <= 0) return '0 yr';
  if (y * SEC_PER_YR < 60) return (y * SEC_PER_YR).toPrecision(2) + ' s';
  if (y < 1 / 365) return Math.round(y * 525960).toLocaleString('en-US') + ' min';
  if (y < 1) return Math.round(y * 365).toLocaleString('en-US') + ' d';
  if (y < 1e4) return Math.round(y).toLocaleString('en-US') + ' yr';
  if (y < 1e6) return (y / 1e3).toFixed(1) + ' kyr';
  if (y < 1e9) return (y / 1e6).toFixed(2) + ' Myr';
  return (y / 1e9).toFixed(2) + ' Gyr';
}

module.exports = {
  SCHEMA,
  TAU,
  Myr,
  Gyr,
  GRID_W,
  GRID_H,
  COSMIC_NOW,
  OMEGA_M,
  OMEGA_R,
  OMEGA_L,
  H0_YR,
  clamp,
  lerp,
  geo,
  smooth,
  rand,
  sampleCosmos,
  scaleFactorLate,
  comovingPhotonDistance,
  comovingHorizonFrom,
  photonArrivalTime,
  roundTripAnalysis,
  recordEvent,
  firstEvent,
  onceEvent,
  dist2,
  gridPos,
  gridDist,
  formatAge,
};
