// ejecta enrichment, multi-star planetary disks, and grazing-orbit scattering.
const { TAU, Myr, clamp, lerp, rand, dist2, recordEvent, firstEvent, onceEvent } = require('./core');

// (so perturbing any mode conserves total integrated mass).
function buildModes(seed) {
  const modes = [];
  for (let i = 0; i < 10; i++) {
    const kx = (1 + Math.floor(rand(seed, i, 101) * 3)) * (rand(seed, i, 102) < 0.5 ? 1 : -1);
    const ky = (1 + Math.floor(rand(seed, i, 103) * 2)) * (rand(seed, i, 104) < 0.5 ? 1 : -1);
    modes.push({
      i,
      kx,
      ky,
      phase: rand(seed, i, 105) * TAU,
      amp: 0.22 / Math.hypot(kx, ky),
    });
  }
  return modes;
}

function evalDensityAndDisp(modes, u, v, growth, modeDelta = null) {
  // u, v in [-1, 1] comoving box
  let delta = 0;
  let psiX = 0;
  let psiY = 0;
  for (const m of modes) {
    const amp = m.amp + (modeDelta && modeDelta.index === m.i ? modeDelta.delta : 0);
    const arg = Math.PI * (m.kx * u + m.ky * v) + m.phase;
    const k2 = Math.max(1, m.kx * m.kx + m.ky * m.ky);
    delta += amp * Math.cos(arg);
    psiX -= (amp * (m.kx / k2) * Math.sin(arg)) / Math.PI;
    psiY -= (amp * (m.ky / k2) * Math.sin(arg)) / Math.PI;
  }
  const g = clamp(growth, 0, 1.35);
  return { delta: delta * g, x: u + psiX * g * 0.9, y: v + psiY * g * 0.9 };
}

// Compute a compact 16x10 overdensity summary grid for renderer & tests.
function samplePerturbationField(seed, growth = 1, modeDelta = null) {
  const modes = buildModes(seed);
  const cols = 16;
  const rows = 10;
  const grid = new Array(cols * rows);
  let sum = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const u = ((c + 0.5) / cols) * 2 - 1;
      const v = ((r + 0.5) / rows) * 2 - 1;
      const d = evalDensityAndDisp(modes, u, v, growth, modeDelta).delta;
      grid[r * cols + c] = d;
      sum += d;
    }
  }
  // Remove tiny discretization residual so spatial mean is identically zero.
  const mean = sum / grid.length;
  for (let i = 0; i < grid.length; i++) grid[i] -= mean;
  return { cols, rows, grid, mean: 0 };
}

const REGION_NAMES = Array.from({ length: 14 }, (_, i) => 'Region ' + String(i + 1).padStart(2, '0'));
function createCosmicRegions(seed, modeDelta = null) {
  const modes = buildModes(seed);
  // Seeded lattice anchors displaced by the primordial Zel'dovich field so
  // every knot literally traces back to an initial overdensity coordinate (q_x, q_y).
  const base = [
    [-0.78, -0.45],
    [-0.64, 0.14],
    [-0.84, 0.55],
    [-0.36, -0.34],
    [-0.26, 0.16],
    [-0.2, 0.62],
    [0.05, -0.46],
    [0.02, -0.02], // Primary region near center-ish right (index 7)
    [0.14, 0.42],
    [0.32, -0.38],
    [0.42, 0.08],
    [0.3, 0.72],
    [0.64, -0.18],
    [0.86, 0.18],
  ];
  const regions = base.map(([qx, qy], i) => {
    const jitterX = (rand(seed, i, 201) - 0.5) * 0.1;
    const jitterY = (rand(seed, i, 202) - 0.5) * 0.12;
    const u = qx + jitterX;
    const v = qy + jitterY;
    const displaced = evalDensityAndDisp(modes, u, v, 0.82, modeDelta);
    const x = displaced.x * 240; // logical cosmic map units (-240..240)
    const y = displaced.y * 125; // (-125..125)
    // Make region 7 the primary origin cluster, region 10 ~6 Gly (round-trip possible!),

    let comovingDistGly = Math.hypot((u - base[7][0]) * 7.2, (v - base[7][1]) * 7.2);
    let unbound = false;
    if (i === 7) comovingDistGly = 0;
    else if (i === 10) {
      comovingDistGly = 6.0;
      unbound = true;
    } else if (i === 13) {
      comovingDistGly = 9.0;
      unbound = true;
    } else if (i === 0 || i === 2) {
      comovingDistGly = 10.6;
      unbound = true;
    } else if (i === 11) {
      comovingDistGly = 7.8;
      unbound = true;
    } else {
      comovingDistGly = clamp(comovingDistGly, 0.4, 5.2);
    }
    const baseMass = 0.75 + rand(seed, i, 205) * 1.15 + Math.max(0, displaced.delta) * 0.6;
    return {
      id: i,
      name: REGION_NAMES[i],
      qx: u,
      qy: v,
      x,
      y,
      comovingDistGly,
      unbound,
      mass: baseMass,
      dust: 0.08 + rand(seed, i, 206) * 0.22,
      activity: 0,
      coverage: 0,
      irExcess: 0,
      plannerMode: 'none', // 'none' | 'autonomous' | 'centralized'
      hubAlive: false,
      hubId: null,
      autonomous: false,
      originId: null,
      bornAt: null,
      lastAction: null,
      lastDecisionTick: null,
      forecast: null,
      feedbackCycles: [],
      observations: {}, // key: otherRegionId -> { year, mass, coverage, irExcess, activity, inferredMass }
      knowledgeGaps: [], // intervals [y0, y1] where no observations arrived
      lastRevision: 0,
      neighbors: [],
    };
  });
  // Filament adjacency graph (connect each knot to 2-3 nearest knots for curved gas streams).
  for (let i = 0; i < regions.length; i++) {
    const sorted = regions
      .filter((r) => r.id !== i)
      .map((r) => ({ id: r.id, d: dist2(regions[i].x, regions[i].y, r.x, r.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);
    for (const { id } of sorted) {
      if (!regions[i].neighbors.includes(id)) regions[i].neighbors.push(id);
      if (!regions[id].neighbors.includes(i)) regions[id].neighbors.push(i);
    }
  }
  return regions;
}

// Create 36 representative clouds in the primary region's local stellar neighborhood.
function createClouds(seed) {
  const clouds = [];
  for (let i = 0; i < 36; i++) {
    const r = i === 0 ? 0 : 4.5 + 31 * Math.sqrt(rand(seed, i, 12));
    const angle = TAU * rand(seed, i, 24);
    const arm = Math.sin(angle * 2 + r * 0.14) * 3.5;
    const x = i === 0 ? 0 : r * Math.cos(angle) + arm * 0.35;
    const y = i === 0 ? 0 : r * Math.sin(angle) * 0.86;
    clouds.push({
      i,
      x,
      y,
      gas: 58,
      metal: 0,
      locked: 0,
      rocks: 0,
      density: i === 1 ? 0.96 : i === 2 ? 0.78 : 0.44 + 0.56 * rand(seed, i, 33),
      shear: (rand(seed, i, 38) - 0.5) * 0.6,
      collapse: 0,
      star: null,
      sun: null,
      remnant: 0,
      ash: 0,
      cavity: 0,
      source: null,
      systemId: null,
      extracted: 0,
      collectorCoverage: 0,
      collectorMass: 0,
      retiredMass: 0,
      irExcess: 0,
      waterBase: 0.22 + 0.68 * rand(seed, i, 68),
      orbitBase: 0.86 + 0.28 * rand(seed, i, 67),
    });
  }
  // Ensure two clear neighbor clouds for the early filament gas-capture parcel fork.
  clouds[1].x = -11;
  clouds[1].y = 4.2;
  clouds[2].x = 12.5;
  clouds[2].y = -4.6;
  return clouds;
}

// apocenter = 1, GM = 1, tangential speed u as fraction of local circular speed.
// r_p = u^2 / (2 - u^2). For u=0.84 -> 0.545; u=0.86 -> 0.587.
function grazingPericenter(u, apocenter = 1) {
  const u2 = u * u;
  return (apocenter * u2) / Math.max(0.01, 2 - u2);
}

// Create a multi-planet accretion disk around an enriched star.
function createPlanetarySystem(s, cloud) {
  const sid = cloud.i;
  const m = cloud.sun.mass;
  const lum = m ** 3.45;
  const hz = Math.sqrt(lum); // nominal habitable distance in AU
  // A disk's angular momentum sets a common radial scale. Recently
  // enriched gas shields volatiles, while near-star bodies can boil dry.
  const radial = 0.88 + rand(s.seed, sid, 850) * 1.33;
  const count = 4 + (rand(s.seed, sid, 401) > 0.45 ? 1 : 0);
  const planets = [];
  for (let p = 0; p < count; p++) {
    const a = radial * hz * (0.42 + p * 0.46 + (rand(s.seed, sid, p, 402) - 0.5) * 0.14);
    const e = 0.01 + rand(s.seed, sid, p, 403) * 0.08;
    const isTarget = p === 1;

    const rockScale = clamp(cloud.rocks / 0.12, 0.2, 1.5);
    const rock =
      (isTarget ? 0.92 + rand(s.seed, sid, p, 404) * 0.35 : 0.35 + rand(s.seed, sid, p, 404) * 1.1) *
      rockScale;
    const volatiles = isTarget
      ? clamp(
          cloud.waterBase *
            (0.7 + 0.5 * rand(s.seed, sid, 405)) *
            clamp((cloud.metal + cloud.rocks) / 0.46, 0.18, 1),
          0.025,
          1.1,
        )
      : p >= 2
        ? clamp(0.45 + rand(s.seed, sid, p, 405) * 0.9, 0.2, 1.4)
        : clamp(0.03 + rand(s.seed, sid, p, 405) * 0.12, 0.01, 0.2);
    const atm = isTarget ? 0.55 + rand(s.seed, sid, p, 406) * 0.95 : 0.08 + rand(s.seed, sid, p, 406) * 0.65;
    planets.push({
      id: p,
      name: 'S' + sid + '-' + String.fromCharCode(98 + p),
      a,
      e,
      omega: rand(s.seed, sid, p, 407) * TAU,
      phase: rand(s.seed, sid, p, 408) * TAU,
      period: Math.sqrt((a * a * a) / Math.max(0.2, m)),
      rock,
      volatiles,
      water: isTarget ? volatiles : volatiles * 0.6,
      atm,
      air: atm,
      oxygen: 0,
      sink: 0.16,
      ice: 0,
      albedo: 0.26,
      temp: 1200,
      internalHeat: 1.0,
      spin: 0.6 + rand(s.seed, sid, p, 409) * 1.8,
      impacts: 0,
      waterLoss: 0,
      surfaceType: 'magma',
      hasLife: false,
      born: s.year,
      worldId: null,
    });
  }

  const targetA = planets[1].a;
  const apocenter = targetA / 0.56;
  const body = {
    id: 0,
    apocenter,
    targetPlanet: 1,
    u: 0.84, // default fraction of circular speed at apocenter
    uAlt: 0.86,
    phase: rand(s.seed, sid, 420) * 0.9 - 0.45,
    angle: 0.45,
    mass: 0.18,
    volatiles: 0.34,
    active: true,
    crossed: false,
    impacted: false,
    outcome: null, // 'hit' | 'miss' | 'grazed'
  };
  const sys = {
    id: sid,
    starMass: m,
    born: s.year,
    end: cloud.sun.end,
    lum,
    planets,
    scattered: [body],
    dustClear: 0,
    primary: s.host === sid,
  };
  return sys;
}

function classifySurface(pl, ageYears) {
  if (pl.temp > 720 || (ageYears < 25 * Myr && pl.internalHeat > 0.72)) return 'magma';
  if (pl.atm < 0.08 && pl.water < 0.05) return 'stripped';
  if (pl.temp > 375 && pl.water > 0.05) return 'steam';
  if (pl.ice > 0.72 || pl.temp < 248) return 'ice';
  if (pl.water > 0.12 && pl.temp >= 248 && pl.temp <= 375) return pl.oxygen > 0.16 ? 'temperate' : 'ocean';
  return 'rocky';
}

function updatePlanetarySystem(s, sys, dtYr) {
  const cloud = s.clouds[sys.id];
  if (!cloud?.sun) return;
  if (s.year >= sys.end) {
    if (!sys.retired) {
      sys.retired = true;
      sys.lum = 0;
      const w = s.worlds[sys.id];
      if (w) {
        w.extinct = true;
        w.remains = { population: w.population, archive: w.archive.length, families: w.towns.length };
        w.mat = [];
        w.animals = [];
        w.predators = [];
        w.collectives = [];
        w.forest = {};
        w.biomass = 0;
        w.population = 0;
        w.power = 0;
        for (const m of w.machines) m.online = false;
        for (const p of sys.planets) {
          p.temp = 30;
          p.surfaceType = 'ice';
          p.ice = 1;
        }
        recordEvent(
          s,
          'retire',
          sys.planets[1].name + ' loses its star',
          'Main-sequence fuel exhausted. The surface model ends here. Outbound settlements continue independently.',
          'world:' + sys.id,
          { scale: 'system', worldId: sys.id, parent: firstEvent(s, 'planet', sys.id)?.id },
        );
      }
    }
    return;
  }
  const age = s.year - sys.born;
  const lumNow = sys.starMass ** 3.45 * (0.82 + 0.43 * clamp(age / 9e9));
  sys.lum = lumNow;
  sys.dustClear = clamp(sys.dustClear + dtYr / (120 * Myr));

  for (const pl of sys.planets) {
    pl.phase = (pl.phase + (TAU * Math.min(dtYr, 50 * Myr)) / Math.max(0.05, pl.period * 1e7)) % TAU;
    pl.internalHeat = Math.exp(-age / (900 * Myr));
    const albedo = clamp(0.24 + 0.34 * pl.ice + 0.08 * clamp(pl.atm - 0.8), 0.1, 0.82);
    pl.albedo = albedo;
    // Radiative balance benchmark S(1-A)/4 against emitted thermal flux + greenhouse + cooling.
    const eqSolar = 278 * ((lumNow * (1 - albedo)) / Math.max(0.08, pl.a * pl.a)) ** 0.25;
    const eqTemp = eqSolar + 16 + 22 * Math.log(1 + Math.max(0, pl.air) * 2.0);
    const coolTerm = 1040 * Math.exp(-age / (52 * Myr));
    pl.temp = eqTemp + coolTerm;
    const rate = Math.min(1, dtYr / (35 * Myr));
    pl.ice = clamp(pl.ice + rate * (pl.temp < 262 ? 0.18 : pl.temp > 272 ? -0.22 : 0));
    pl.air = clamp(pl.air + rate * (0.011 + 0.025 * pl.ice - 0.014 * pl.oxygen), 0.02, 4.0);
    pl.atm = pl.air;
    if (pl.temp > 365 && age > 260 * Myr) {
      const lost = Math.min(pl.water, rate * 0.045);
      pl.water -= lost;
      pl.waterLoss += lost;
    }
    pl.surfaceType = classifySurface(pl, age);
  }

  for (const b of sys.scattered) {
    if (!b.active || b.crossed) continue;
    b.angle += Math.min(dtYr / (45 * Myr), 0.45);
    if (b.angle >= Math.PI && age > 28 * Myr) {
      b.crossed = true;
      const target = sys.planets[b.targetPlanet];
      const rp = grazingPericenter(b.u, b.apocenter);
      const crossesLane = rp <= target.a * 1.015;
      if (crossesLane) {
        const phaseDiff = Math.abs(Math.sin(0.5 * (target.phase - b.phase)));
        const hit = phaseDiff < 0.58;
        if (hit) {
          b.impacted = true;
          b.outcome = 'hit';
          target.impacts++;

          const impactSpeed = Math.sqrt(2 / Math.max(0.1, rp) - 1 / b.apocenter);
          const escapeLoss = impactSpeed > 1.48 ? 0.28 * target.air : 0.06 * target.air;
          const retainedWater = impactSpeed > 1.55 ? b.volatiles * 0.28 : b.volatiles * 0.72;
          target.water = clamp(target.water + retainedWater - (impactSpeed > 1.55 ? 0.14 : 0), 0, 1.5);
          target.volatiles = clamp(target.volatiles + retainedWater, 0, 1.5);
          target.air = Math.max(0.03, target.air - escapeLoss);
          target.atm = target.air;
          target.temp += 140 * impactSpeed;
          target.surfaceType = classifySurface(target, age);
          if (target.air < 0.1 && target.waterLoss > 0.1) {
            recordEvent(
              s,
              'escape',
              'Atmospheric escape',
              'Impact heating on ' + target.name + ' exceeded retention. Thin volatiles were stripped.',
              'planet:' + sys.id + ':' + target.id,
              { scale: 'system', worldId: sys.id },
            );
          } else {
            recordEvent(
              s,
              'impact_delivery',
              'Icy body strikes ' + target.name,
              'Pericenter ' +
                (rp / b.apocenter).toFixed(3) +
                ' apocenter. Delivered volatiles and heated the surface.',
              'planet:' + sys.id + ':' + target.id,
              { scale: 'system', worldId: sys.id },
            );
          }
          b.volatiles = 0;
          b.active = false;
        } else {
          b.outcome = 'miss';
        }
      } else {
        b.outcome = 'grazed';
      }
    }
  }
}

function previewGrazingOrbit(s, sysId, bodyId = 0) {
  const sys = s.systems.find((x) => x.id === sysId);
  if (!sys) return null;
  const b = sys.scattered[bodyId];
  if (!b || b.crossed) return null;
  const target = sys.planets[b.targetPlanet];
  const uA = clamp(b.u, 0.72, 0.96);
  const uB = clamp(uA === b.u ? b.uAlt : b.u, 0.72, 0.96);
  const rpA = grazingPericenter(uA, b.apocenter);
  const rpB = grazingPericenter(uB, b.apocenter);
  const laneRatio = target.a / b.apocenter;
  return {
    kind: 'grazing',
    sysId,
    bodyId,
    label: 'Close encounter · ' + target.name,
    paramLabel: 'Tangential speed u at apocenter',
    apocenter: b.apocenter,
    laneRatio,
    paths: [
      {
        id: 'A',
        label: 'u = ' + uA.toFixed(2) + ' → rₚ ' + (rpA / b.apocenter).toFixed(3),
        u: uA,
        rp: rpA,
        rpRatio: rpA / b.apocenter,
        crossesLane: rpA <= target.a * 1.015,
        action: { kind: 'graze_u', params: { sysId, bodyId, u: uA } },
      },
      {
        id: 'B',
        label: 'u = ' + uB.toFixed(2) + ' → rₚ ' + (rpB / b.apocenter).toFixed(3),
        u: uB,
        rp: rpB,
        rpRatio: rpB / b.apocenter,
        crossesLane: rpB <= target.a * 1.015,
        action: { kind: 'graze_u', params: { sysId, bodyId, u: uB } },
      },
    ],
  };
}

function previewGasCapture(s) {
  const c1 = s.clouds[1];
  const c2 = s.clouds[2];
  if (!c1 || !c2) return null;
  const p = s.parcel || { x: 1.45, y: 8.5, vx: 0.04, vy: -0.22 };
  const roll = (dvx) => {
    let x = p.x;
    let y = p.y;
    let vx = p.vx + dvx;
    let vy = p.vy;
    const pts = [[x, y]];
    let captured = null;
    for (let step = 0; step < 34; step++) {
      const d1 = Math.max(2.0, Math.hypot(c1.x - x, c1.y - y));
      const d2 = Math.max(2.0, Math.hypot(c2.x - x, c2.y - y));
      const g1 = (c1.gas + c1.density * 18) / (d1 * d1);
      const g2 = (c2.gas + c2.density * 18) / (d2 * d2);
      vx += ((c1.x - x) / d1) * g1 * 0.08 + ((c2.x - x) / d2) * g2 * 0.08;
      vy += ((c1.y - x * 0 - y) / d1) * g1 * 0.08 + ((c2.y - y) / d2) * g2 * 0.08;
      x += vx;
      y += vy;
      pts.push([x, y]);
      if (d1 < 3.6) {
        captured = c1.i;
        break;
      }
      if (d2 < 3.6) {
        captured = c2.i;
        break;
      }
    }
    return { pts, captured };
  };
  const a = p.route?.length ? { pts: [[p.x, p.y], ...p.route], captured: p.destination } : roll(-0.18);
  const b = roll(0.24);
  return {
    kind: 'gas_capture',
    label: 'Gas capture',
    paramLabel: 'Shear deflection v⊥ at filament junction',
    paths: [
      {
        id: 'A',
        label: 'Keep current velocity',
        dvx: -0.18,
        captured: a.captured,
        points: a.pts,
        action: null,
      },
      {
        id: 'B',
        label: 'Increase transverse velocity',
        dvx: 0.24,
        captured: b.captured,
        points: b.pts,
        action: { kind: 'deflect_parcel', params: { dvx: 0.24 } },
      },
    ],
  };
}

// Stellar evolution step: massive Pop III stars, supernovae leaving compact remnants +
// expanding ejecta shells carrying metals, cavity excavation, and multi-system disk formation.
function stepStellar(s) {
  const c = s.cosmos;
  const dtMyr = s.dt / Myr;
  if (c.Tcmb < 3000) {
    onceEvent(
      s,
      'clear',
      'Neutral atoms form',
      'Photons now travel farther between collisions. Primordial density peaks persist at the same coordinates.',
      'sky',
      { parent: firstEvent(s, 'birth')?.id, scale: 'cosmic' },
    );
  }
  if (!s.parcel && firstEvent(s, 'clear') && s.host === null) {
    s.clouds[0].gas -= 2;
    s.parcel = { mass: 2, x: 1.45, y: 8.5, vx: 0.04, vy: -0.22, target: null, resolved: false };
  }
  if (s.parcel && !s.parcel.resolved && firstEvent(s, 'clear')) {
    if (s.year > 1 * Myr) {
      const p = s.parcel;
      const route = previewGasCapture(s).paths[s.flags.parcelDvx > 0 ? 1 : 0];
      if (!p.route || p.dv !== (s.flags.parcelDvx ?? null)) {
        p.dv = s.flags.parcelDvx ?? null;
        p.route = route.points.slice(1);
        p.destination = route.captured;
      }
      const point = p.route.splice(0, s.year > 100 * Myr ? 3 : 1).at(-1);
      if (point) [p.x, p.y] = point;
      if (!p.route.length) {
        p.resolved = true;
        p.target = p.destination;
        if (p.target !== null) {
          const cl = s.clouds[p.target];
          cl.gas += p.mass;
          p.mass = 0;
          recordEvent(
            s,
            'capture',
            'Gas settles in cloud ' + p.target,
            'Two solar masses joined the cloud. Density rose and collapse accelerated.',
            'cloud:' + p.target,
            { scale: 'cluster', parent: firstEvent(s, 'clear')?.id },
          );
          cl.density = clamp(cl.density + 0.12, 0.4, 1.15);
        }
      }
    }
  }
  if (c.sfr <= 0) return;

  if (!s.ejectaShells) s.ejectaShells = [];
  const activeShells = [];
  for (const sh of s.ejectaShells) {
    sh.r += dtMyr * 0.42;
    for (const b of s.clouds) {
      if (sh.reached.includes(b.i)) continue;
      const d = dist2(sh.x, sh.y, b.x, b.y);
      if (d <= sh.r && d <= sh.maxR) {
        sh.reached.push(b.i);
        const share = sh.metal / Math.max(1, sh.targets);
        b.metal += share;
        if (share > 0 && !b.source) {
          b.source = { cloud: sh.from, year: s.year, event: sh.eventId };
        }
      }
    }
    if (sh.r < sh.maxR + 3) activeShells.push(sh);
  }
  s.ejectaShells = activeShells;

  for (const a of s.clouds) {
    if (a.star && a.star.end <= s.year + 1e-5) {
      const m = a.star.mass;
      a.star = null;
      const remnantMass = m * 0.18;
      a.locked += remnantMass;
      a.remnant += remnantMass;
      a.cavity = clamp(a.cavity + 0.55);
      s.bursts++;
      const metal = m * 0.068 * clamp(s.options.zYield);
      const returnedGas = m * 0.82 - metal;
      a.gas += returnedGas;
      const peers = s.clouds.filter((b) => dist2(a.x, a.y, b.x, b.y) < 12.5);
      const evId = recordEvent(
        s,
        'enrich',
        'Heavy elements disperse',
        'Cloud ' +
          a.i +
          ' expelled ' +
          metal.toFixed(2) +
          ' solar masses of heavy elements toward ' +
          peers.length +
          ' sites.',
        'c' + a.i,
        { parent: firstEvent(s, 'ignite')?.id, scale: 'cluster' },
      );
      if (metal > 0) {
        // Immediate deposit into source + shell propagation to neighbors (conserves exact metal mass!).
        const shareSelf = metal / Math.max(1, peers.length);
        a.metal += shareSelf;
        if (!a.source) a.source = { cloud: a.i, year: s.year, event: evId };
        if (peers.length > 1) {
          s.ejectaShells.push({
            from: a.i,
            x: a.x,
            y: a.y,
            r: 0.5,
            maxR: 12.5,
            metal: metal - shareSelf,
            targets: peers.length - 1,
            reached: [a.i],
            eventId: evId,
          });
        }
      }
      a.ash = s.year;
    }

    if (!a.star && !a.sun && a.gas > 13) {
      a.collapse +=
        dtMyr *
        a.density *
        (1 + (s.flags.modeDelta?.delta || 0) * Math.cos(a.x * 0.17 + a.y * 0.04)) *
        (0.00045 + 0.032 * c.sfr) *
        (1 - a.cavity * 0.15);
      if (a.collapse >= 1) {
        a.collapse = 0;
        if (a.metal >= 0.24 && a.gas >= 1.1) {
          const m = 0.86 + rand(s.seed, a.i, 35) * 0.24;
          a.gas -= m;
          a.sun = { mass: m, born: s.year, end: s.year + 10e9 / m ** 2.5 };
          a.water = a.waterBase;
          a.orbit = a.orbitBase;
          if (s.host === null) {
            s.host = a.i;
            recordEvent(
              s,
              'disk',
              'Protoplanetary disk forms',
              'Star S' + a.i + ' inherits heavy elements from cloud ' + (a.source?.cloud ?? a.i) + '.',
              'c' + a.i,
              { parent: a.source?.event, materialFrom: 'c' + (a.source?.cloud ?? a.i), scale: 'system' },
            );
          }
        } else {
          const mass = 12 + Math.max(0, Math.min(2, a.gas - 58));
          a.star = {
            mass,
            end: s.year + (7 + rand(s.seed, a.i, s.bursts, 8) * 19) * Myr * (12 / mass) ** 2.5,
          };
          a.gas -= a.star.mass;
          onceEvent(
            s,
            'ignite',
            'First light sources ignite',
            'Dense gas knots collapse into short-lived massive stars.',
            'c' + a.i,
            { parent: firstEvent(s, 'clear')?.id, scale: 'cluster' },
          );
        }
      }
    }

    if (a.sun && s.year > a.sun.born && a.rocks < 0.15) {
      const amount = Math.min(a.metal, 0.15 - a.rocks, dtMyr * 0.0055 * (0.6 + a.density));
      a.metal -= amount;
      a.rocks += amount;

      if (a.rocks >= 0.11 && a.systemId === null && s.systems.length < 4) {
        const sys = createPlanetarySystem(s, a);
        a.systemId = sys.id;
        s.systems.push(sys);
        {
          onceEvent(
            s,
            'planet',
            'Worlds accrete in orbit',
            'Rocky and icy bodies assemble around S' + a.i + '. Scattered bodies cross the inner lanes.',
            'planet:' + sys.id + ':1',
            { parent: firstEvent(s, 'disk')?.id, scale: 'system', worldId: sys.id },
          );
        }
      }
    }
  }

  // Advance every active planetary system independently (leaving one lets the others keep evolving!).
  for (const sys of s.systems) {
    updatePlanetarySystem(s, sys, s.dt);
  }
}

// Strict mass accounting across gas, stars, remnants, rocks, and metals in transit.
function cosmicMass(s) {
  const cloudSum = s.clouds.reduce(
    (sum, a) => sum + a.gas + a.metal + a.locked + a.rocks + (a.sun?.mass || 0) + (a.star?.mass || 0),
    0,
  );
  const shellSum = (s.ejectaShells || []).reduce((sum, sh) => {
    const deliveredCount = Math.max(0, sh.reached.length - 1);
    const remaining = Math.max(0, sh.targets - deliveredCount);
    return sum + (sh.metal * remaining) / Math.max(1, sh.targets);
  }, 0);
  return cloudSum + shellSum + (s.parcel?.mass || 0);
}

module.exports = {
  buildModes,
  evalDensityAndDisp,
  samplePerturbationField,
  createCosmicRegions,
  createClouds,
  grazingPericenter,
  createPlanetarySystem,
  classifySurface,
  previewGrazingOrbit,
  previewGasCapture,
  stepStellar,
  cosmicMass,
};
