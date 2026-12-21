// evolving replicators, multicellular collectives, forest ecology, predators,

const {
  GRID_W,
  GRID_H,
  TAU,
  clamp,
  lerp,
  rand,
  gridPos,
  gridDist,
  recordEvent,
  firstEvent,
  onceEvent,
} = require('./core');

const terrainCache = new Map();

// Generates a continuous 96x64 world map with a meandering river, dirt trail crossing,
// distinctive rock outcrop beside the trail (creating real line-of-sight occlusion!),
// hydrothermal pools, and forest elevation bands.
function terrain(seed, worldId = 0) {
  const key = seed + ':' + worldId;
  if (terrainCache.has(key)) return terrainCache.get(key);
  const elevation = new Float32Array(GRID_W * GRID_H);
  const river = new Uint8Array(GRID_W * GRID_H);
  const trail = new Uint8Array(GRID_W * GRID_H);
  const rockMask = new Uint8Array(GRID_W * GRID_H);
  const poolMask = new Uint8Array(GRID_W * GRID_H);
  const tidal = [];
  const land = [];
  const neighbors = new Array(GRID_W * GRID_H);
  const phase = rand(seed, worldId, 600) * TAU;
  const rockCx = 53;
  const rockCy = 29;
  const trailY = 33;

  for (let y = 0; y < GRID_H; y++) {
    const riverCx = 42 + Math.sin(y * 0.13 + phase * 0.2) * 3.8 + Math.cos(y * 0.05) * 1.6;
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      const distRiver = Math.abs(x - riverCx);
      const isRiver = distRiver < 3.4;
      const isShore = distRiver >= 3.4 && distRiver < 6.4;
      const pathY = trailY + Math.sin(x * 0.12) * 1.5;
      const isCrossTrail = Math.abs(y - pathY) < 1.8 && Math.abs(x - 48) < 28;
      const isBankTrail = Math.abs(x - (riverCx + 5.2)) < 1.45 && y > 4 && y < GRID_H - 4;
      const isRock = Math.hypot((x - rockCx) / 3.2, (y - rockCy) / 2.2) < 1.0 && !isRiver;
      const hills =
        0.34 * Math.sin(x * 0.18 + y * 0.07 + phase) +
        0.28 * Math.cos(y * 0.24 - x * 0.09) +
        0.16 * Math.sin(x * 0.35 + y * 0.31) +
        0.08 * rand(seed, i, worldId, 18);
      let z = 0.85 + hills;
      if (isRiver) z = -0.35 - 0.18 * (1 - distRiver / 3.4);
      else if (isShore) z = lerp(-0.08, 0.52, (distRiver - 3.4) / 3.0);
      else if (isRock) z = 2.05 + 0.35 * (1 - Math.hypot((x - rockCx) / 3.2, (y - rockCy) / 2.2));
      else if (isCrossTrail || isBankTrail) z = Math.max(0.46, Math.min(0.72, z));

      elevation[i] = z;
      if (isRiver) river[i] = 1;
      if (isCrossTrail || isBankTrail) trail[i] = 1;
      if (isRock) rockMask[i] = 1;
      if (isShore && y > 20 && y < 44) poolMask[i] = 1;
      if (z > -0.45 && z < 0.56) tidal.push(i);
      if (z >= 0.45 && !isRock && !isRiver) land.push(i);

      neighbors[i] = [i - GRID_W, i + GRID_W, x ? i - 1 : -1, x < GRID_W - 1 ? i + 1 : -1].filter(
        (j) => j >= 0 && j < GRID_W * GRID_H,
      );
    }
  }

  const outcrop = {
    x: rockCx,
    y: rockCy,
    i: rockCy * GRID_W + rockCx,
    clearingX: 47,
    clearingY: 33,
    ambushX: 60,
    ambushY: 33,
    detourX: 54,
    detourY: 37,
  };
  const m = { elevation, river, trail, rockMask, poolMask, tidal, land, neighbors, outcrop };
  if (terrainCache.size >= 10) terrainCache.delete(terrainCache.keys().next().value);
  terrainCache.set(key, m);
  return m;
}

// Check if line of sight between (ax, ay) and (bx, by) is blocked by rock outcrop.
function lineOfSightBlocked(m, ax, ay, bx, by) {
  const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)));
  for (let k = 1; k < steps; k++) {
    const x = Math.round(lerp(ax, bx, k / steps));
    const y = Math.round(lerp(ay, by, k / steps));
    if (x >= 0 && x < GRID_W && y >= 0 && y < GRID_H) {
      if (m.rockMask[y * GRID_W + x]) return true;
    }
  }
  return false;
}

function createWorldState(s, sysId, planet) {
  const m = terrain(s.seed, sysId);

  return {
    sysId,
    planetId: planet.id,
    planetName: planet.name,
    born: s.year,

    compartments: [
      { kind: 'vent', i: 32 * GRID_W + 42, gradient: 0.25, wetCycle: 1.0, active: true },
      { kind: 'pool', i: 30 * GRID_W + 46, gradient: 0.18, wetCycle: 0.65, active: true },
      { kind: 'plume', i: 40 * GRID_W + 41, gradient: 0.12, wetCycle: 0.4, active: true },
    ],
    fractureDiverted: false,
    gradient: 0,
    ventLifetime: (0.45 + rand(s.seed, sysId, 909) * 1.3) * 1e9,
    reducingFlux: 0.4 * rand(s.seed, sysId, 910) ** 2,

    mat: [],
    collectives: [],
    round: 0,
    tide: 0,
    oxygen: 0,
    sink: 0.16,
    sediment: {},
    fossils: [],
    ash: 0,
    carbon: 0,
    stock: Math.floor(Math.max(40, planet.rock * 240)),

    forest: {},
    biomass: 0,
    adapt: 0,
    animals: [],
    predators: [],
    lastFalseAlarm: null,
    memoryCount: 0,
    insight: 0,
    lastLesson: null,

    towns: [],
    travelers: [],
    archive: [],
    monuments: [],
    decoderAlive: true,
    population: 0,
    power: 0,
    array: 0,
    machines: [],
    stations: [],
    minds: [],
    nextId: 1,
    outcrop: m.outcrop,
    localSec: 0,
  };
}

function stepWorldPrebiotic(s, w, pl, dtYr) {
  const m = terrain(s.seed, w.sysId);
  const liquid = pl.temp > 250 && pl.temp < 375 && pl.ice < 0.88 && pl.water > 0.1;
  if (!liquid) {
    if (pl.ice > 0.72) {
      onceEvent(
        s,
        'ice',
        'Ice closes over the pools',
        'Surface water freezes. Sub-ice vents remain warm.',
        'world:' + w.sysId,
        {
          scale: 'surface',
          worldId: w.sysId,
        },
      );
    }
    return false;
  }
  onceEvent(
    s,
    'ocean',
    'Water settles into channels',
    'Liquid pools collect beside the spreading ridge and river corridor.',
    'world:' + w.sysId,
    { parent: firstEvent(s, 'planet', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
  );
  // Prebiotic chemical gradients oscillate in compartments; fracture diversion alters interval.
  const cycleMult = w.fractureDiverted ? 0.55 : 1.0;
  for (const c of w.compartments) {
    c.gradient = clamp(
      c.gradient + (dtYr / 60e6) * pl.water * c.wetCycle * cycleMult * (c.active ? 0.45 : -0.3),
    );
  }
  if (!firstEvent(s, 'life', w.sysId) && s.options.origin && !s.flags.sterile) {
    const avgGrad = w.compartments.reduce((sum, c) => sum + c.gradient, 0) / w.compartments.length;
    const supply = clamp(1 - (s.year - w.born) / (w.ventLifetime * 1.8));
    w.gradient *= Math.exp(-dtYr / 650e6);
    w.gradient +=
      supply *
      (dtYr / 80e6) *
      pl.water *
      (1 - pl.ice) *
      (0.45 + avgGrad * 0.9) *
      (0.65 + 0.5 * rand(s.seed, s.tick, w.sysId, 45));
    const threshold = 1.15 + rand(s.seed, w.sysId, 5) * 1.1;
    if (w.gradient >= threshold) {
      const pool = m.tidal.filter((i) => m.poolMask[i]);
      const source = pool.length >= 12 ? pool : m.tidal;
      for (let k = 0; k < 12; k++) {
        const i = source[Math.floor((source.length * (k + 0.5)) / 12)];
        if (!w.mat.some((a) => a.i === i)) {
          w.mat.push({
            id: w.nextId++,
            parent: null,
            root: k + 1,
            g: 0,
            i,
            trait: k % 3, // 0 reactive, 1 rhythmic, 2 learned
            producer: k % 3 === 0,
            coop: k % 2 === 0,
            energy: 2.5,
            estimate: 0,
            last: 0,
            shut: false,
          });
        }
      }
      recordEvent(
        s,
        'life',
        'Inherited variation begins',
        'Origin hypothesis · founding replicators persist in mineral-rich pools. Color marks response strategy.',
        'world:' + w.sysId,
        { parent: firstEvent(s, 'ocean', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
      );
    }
  }
  return true;
}

function stepTideAndEvolution(s, w, pl) {
  const m = terrain(s.seed, w.sysId);
  const n = ++w.round;
  const phase = n * 0.72;
  const signal = Math.sin(phase) * 0.36;
  w.tide = signal;
  const next = [];
  const used = new Set(w.mat.map((a) => a.i));
  let produced = 0;
  let coopCount = 0;
  let coopEnergy = 0;

  for (const a of w.mat) {
    const isolated = Boolean(s.flags.closed && m.poolMask[a.i]);
    const level = isolated ? -0.22 + 0.06 * Math.sin(n * 0.14) : signal;
    const env = level - m.elevation[a.i];
    const wet = env > -0.18;
    const cue = s.flags.scramble ? rand(s.seed, a.id, n, 15) - 0.5 : Math.sin(phase + 0.72) * 0.36;
    const shut = a.trait === 0 ? !wet : a.trait === 1 ? cue < m.elevation[a.i] - 0.16 : a.estimate < -0.1;
    const gain = wet ? (shut ? 0.18 : 0.62) : shut ? -0.04 : -0.52;
    const coopBonus = a.coop && !s.flags.disruptCoop ? 0.08 : a.coop && s.flags.disruptCoop ? -0.12 : 0;
    a.energy = Math.min(
      4,
      a.energy + gain + coopBonus - 0.12 - 0.02 * a.trait - (isolated ? 0.08 : 0) - w.ash * 0.4,
    );
    a.estimate = 0.48 * a.estimate + 0.52 * (env + (env - a.last) * 0.52);
    a.last = env;
    a.shut = shut;
    if (a.coop) {
      coopCount++;
      coopEnergy += Math.max(0, a.energy);
    }

    if (a.energy <= 0 || rand(s.seed, a.id, n, 7) < 0.015) {
      used.delete(a.i);
      w.sediment[a.i] = (w.sediment[a.i] || 0) + 1;
      if (!w.fossils.some((f) => f.root === a.root) && rand(s.seed, a.id, 132) > 0.22) {
        w.fossils.push({ root: a.root, i: a.i, year: s.year, g: a.g });
        onceEvent(
          s,
          'fossil',
          'Mineral deposition',
          'A colony left sediment after dying.',
          'world:' + w.sysId,
          {
            parent: firstEvent(s, 'life', w.sysId)?.id,
            scale: 'surface',
            worldId: w.sysId,
            silent: true,
          },
        );
      }
      continue;
    }
    if (a.producer && wet && !shut) produced += 0.0022 * (1 - pl.ice);
    next.push(a);

    if (a.energy > 2.2 && next.length < 360) {
      const dest = m.neighbors[a.i].filter(
        (j) =>
          !used.has(j) &&
          Math.abs(m.elevation[j]) < 0.58 &&
          (!s.flags.closed || m.poolMask[j] === m.poolMask[a.i]),
      );
      if (dest.length) {
        const j = dest[Math.floor(rand(s.seed, a.id, n) * dest.length)];
        used.add(j);
        a.energy *= 0.55;
        const inherit = s.options.inherit !== false;
        const mut = inherit && rand(s.seed, a.id, n, 9) < 0.06;
        next.push({
          ...a,
          i: j,
          id: w.nextId++,
          parent: a.id,
          g: a.g + 1,
          trait: mut ? (a.trait + 1) % 3 : inherit ? a.trait : Math.floor(rand(s.seed, a.id, n, 11) * 3),
          energy: a.energy * 0.78,
        });
      }
    }
  }
  w.mat = next;

  if (coopCount >= 10 && !s.flags.disruptCoop && coopEnergy / coopCount > 1.2 && w.collectives.length < 18) {
    const rep = w.mat.find((a) => a.coop && !w.collectives.some((c) => c.i === a.i));
    if (rep) {
      w.collectives.push({ id: w.nextId++, i: rep.i, members: 3, root: rep.root, born: s.year });
      onceEvent(
        s,
        'collective',
        'Collective reproduction',
        'Differentiated members exchange energy and reproduce together.',
        'world:' + w.sysId,
        { parent: firstEvent(s, 'life', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
      );
    }
  }
  if (s.flags.disruptCoop && w.collectives.length) {
    w.collectives = w.collectives.slice(0, Math.floor(w.collectives.length * 0.5));
  }

  // Mineral sink absorbs O2 before atmospheric oxygen rises (visible color shift!).
  const sinkAbsorb = Math.min(produced, w.sink);
  w.sink -= sinkAbsorb;
  w.oxygen = clamp(w.oxygen + produced - sinkAbsorb - w.reducingFlux - 0.012 * w.oxygen);
  pl.oxygen = w.oxygen;
  w.source = produced;

  if (!next.length && firstEvent(s, 'life', w.sysId)) {
    onceEvent(
      s,
      'die',
      'The inlet goes silent',
      'No living mat remains. Sediment traces persist.',
      'world:' + w.sysId,
      {
        parent: firstEvent(s, 'life', w.sysId)?.id,
        scale: 'surface',
        worldId: w.sysId,
      },
    );
  }
  if (w.oxygen > 0.16) {
    onceEvent(
      s,
      'air',
      'Free oxygen accumulates',
      'Mineral sinks saturated. Atmospheric chemistry shifts the light reaching the coast.',
      'world:' + w.sysId,
      { parent: firstEvent(s, 'life', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
    );
  }
}

function deliberateGrazer(a, m, w) {
  const cDirect = 1;
  const cCover = 3;
  const cAmbush = 8;

  const ageSec = a.memory.length ? Math.max(0, w.localSec - a.memory[0].detectedAtSec) : 999;
  const belief = a.memory.length ? clamp(a.memory[0].confidence * Math.exp(-ageSec / 120), 0.02, 0.95) : 0.06;
  const expectedDirect = cDirect + cAmbush * belief;
  const expectedCover = cCover;
  const chosen = expectedDirect > expectedCover ? 'cover' : 'direct';
  const fx = m.outcrop.clearingX;
  const fy = m.outcrop.clearingY;
  // Candidate A: direct straight trail past rock; Candidate B: curved covered path below rock.
  const pathA = [
    [fx + 1.5, fy],
    [fx + 5.5, fy - 0.8],
    [fx + 9.5, fy - 0.3],
    [fx + 13.0, fy],
  ];
  const pathB = [
    [fx + 1.2, fy + 1.1],
    [fx + 4.5, fy + 3.2],
    [fx + 8.8, fy + 3.1],
    [fx + 12.2, fy + 1.0],
    [fx + 13.0, fy],
  ];
  const ev = a.memory[0] || null;
  a.forecast = {
    kind: 'agent',
    emitterId: a.id,
    worldId: w.sysId,
    fromX: fx,
    fromY: fy,
    pathA,
    pathB,
    chosen,
    expectedDirect,
    expectedCover,
    belief,
    evidencePos: ev ? [ev.x, ev.y] : null,
    evidenceAgeSec: ev ? Math.round(ageSec) : null,
    predatorActuallyThere: null,
    wrong: false,
  };
  return chosen;
}

function stepEcologyAndMinds(s, w, pl, dtYr) {
  const m = terrain(s.seed, w.sysId);
  const viable = w.oxygen > 0.16 && pl.temp > 250 && pl.temp < 348 && pl.water > 0.14 && !s.flags.sterile;
  const capacity = clamp((w.oxygen - 0.16) * 2.1) * (1 - w.ash) * (1 - pl.ice);

  if (dtYr > 0) {
    if (viable && w.mat.length > 6) {
      w.adapt += Math.min(1, dtYr / 24e6) * capacity * 0.11;
      if (w.adapt > 0.5) {
        for (let k = 0; k < 80; k++) {
          const i = m.land[Math.floor(rand(s.seed, k, s.tick, w.sysId, 18) * m.land.length)];
          if (!w.forest[i]) w.forest[i] = 0.22 + 0.35 * rand(s.seed, i, 77);
        }
        onceEvent(
          s,
          'forest',
          'Forest expansion',
          'Land flora spread along the drainage channel and bury carbon.',
          'world:' + w.sysId,
          { parent: firstEvent(s, 'air', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
        );
      }
    }
    let total = 0;
    for (const key in w.forest) {
      const b = w.forest[key];
      const g = viable ? 0.26 * capacity * (1 - b) - 0.012 - w.ash * 0.3 : -0.18;
      if (b + g < 0.015) delete w.forest[key];
      else {
        w.forest[key] = clamp(b + g);
        total += w.forest[key];
      }
    }
    w.biomass = total;
    const burial = Math.min(pl.air - 0.025, total * 0.000003 * Math.min(1, dtYr / 1e6));
    pl.air -= burial;
    w.carbon += burial;

    if (
      w.collectives.length > 2 &&
      total > 85 &&
      w.mat.length &&
      w.adapt > 0.78 &&
      !firstEvent(s, 'sense', w.sysId)
    ) {
      const root = w.mat[0]?.root || 1;

      const focalId = w.nextId++;
      w.animals.push({
        id: focalId,
        parent: null,
        root,
        i: m.outcrop.clearingY * GRID_W + m.outcrop.clearingX,
        prev: m.outcrop.clearingY * GRID_W + m.outcrop.clearingX - 1,
        x: m.outcrop.clearingX,
        y: m.outcrop.clearingY,
        policy: 2, // planner
        senseRange: 10.5,
        food: 4.5,
        age: 4,
        g: 0,
        route: m.outcrop.clearingY * GRID_W + m.outcrop.clearingX + 12,
        trust: 0.65,
        teacher: null,
        memory: [
          // Seeded strictly from a physical prior pass in the shallows/trail edge
          {
            kind: 'predator',
            x: m.outcrop.ambushX - 3,
            y: m.outcrop.ambushY,
            confidence: 0.44,
            detectedAtSec: 0,
          },
        ],
        belief: 0.4,
        forecast: null,
        focal: true,
      });
      const ids = Object.keys(w.forest).map(Number);
      for (let k = 0; k < 20; k++) {
        const i = ids[Math.floor(rand(s.seed, k, w.sysId, 475) * ids.length)];
        const [x, y] = gridPos(i);
        const policy = k % 3; // reactive, stateful, planner
        w.animals.push({
          id: w.nextId++,
          parent: null,
          root,
          i,
          prev: i,
          x,
          y,
          policy,
          senseRange: policy === 2 ? 10 : 7,
          food: 4.0,
          age: 1,
          g: 0,
          route: i,
          trust: policy === 2 ? 0.55 : 0.25,
          teacher: null,
          memory: [],
          belief: policy === 2 ? 0.12 : 0,
          forecast: null,
          focal: false,
        });
      }
      w.predators.push({
        id: w.nextId++,
        x: m.outcrop.ambushX - 3,
        y: m.outcrop.ambushY,
        homeX: m.outcrop.ambushX - 3,
        homeY: m.outcrop.ambushY,
        facing: Math.PI, // looking west toward rock originally
        blindSpotCos: -0.45,
        senseRange: 9,
        present: true,
      });
      w.localSec = 0;
      recordEvent(
        s,
        'sense',
        'Anticipatory behavior',
        'Memory, reflex and planning coexist at different metabolic costs.',
        'animal:' + w.sysId + ':' + focalId,
        { parent: firstEvent(s, 'forest', w.sysId)?.id, scale: 'surface', worldId: w.sysId, offsetSec: 0 },
      );
      return; // Next tick shows predator departing and the grazer's fallible forecast.
    }
  }
  if (!w.animals.length) return;
  if (!dtYr) w.localSec += 6;

  // Update independent predator(s): walks away from the rock trail after initial encounter

  for (const pr of w.predators) {
    if (s.flags.predatorStays) {
      pr.x = m.outcrop.ambushX - 2.5;
      pr.y = m.outcrop.ambushY;
      pr.present = true;
    } else if (w.localSec >= 12) {
      // Predator leaves north-east behind the trees (out of the focal grazer's sightline!).
      pr.x = lerp(pr.x, m.outcrop.ambushX + 10, 0.45);
      pr.y = lerp(pr.y, m.outcrop.ambushY - 9, 0.45);
      pr.present = false;
    }
  }

  const survivors = [];
  for (const a of w.animals) {
    for (const pr of w.predators) {
      const d = Math.hypot(pr.x - a.x, pr.y - a.y);
      const blocked = !s.flags.clearSightline && lineOfSightBlocked(m, a.x, a.y, pr.x, pr.y);
      if (d <= a.senseRange && !blocked) {
        a.memory = [
          {
            kind: 'predator',
            x: pr.x,
            y: pr.y,
            confidence: clamp(0.62 - d * 0.02, 0.25, 0.85),
            detectedAtSec: w.localSec,
          },
        ];
      } else if (
        s.flags.clearSightline &&
        a.memory.length &&
        Math.hypot(a.memory[0].x - a.x, a.memory[0].y - a.y) <= a.senseRange
      ) {
        a.memory = [];
      }
    }
    if (s.flags.scrambleCues && a.memory.length) {
      a.memory[0].confidence = rand(s.seed, a.id, s.tick, 99) * 0.6;
    }

    // 2. Deliberation vs reflex
    if (a.focal && a.policy === 2) {
      // Execute a committed plan, including the cost of crossing the exposed trail.
      if (a.journey) {
        const j = a.journey;
        if (j.index < j.steps.length) {
          [a.x, a.y] = j.steps[j.index++];
          a.i = Math.round(a.y) * GRID_W + Math.round(a.x);
          const ambush = w.predators.some((p) => p.present && Math.hypot(p.x - a.x, p.y - a.y) < 4);
          if (ambush && !j.hit) {
            j.hit = true;
            a.food -= 8;
          }
          if (j.index === j.steps.length) {
            a.food += 4;
            a.memory = [];
            a.forecast = null;
            w.crossing = { cost: j.cost, hit: !!j.hit, food: a.food, at: w.localSec, id: a.id };
            // Food surplus at the destination supports an extra learner.
            if (a.food > 5.4) {
              a.food -= 2.3;
              survivors.push({
                ...a,
                id: w.nextId++,
                parent: a.id,
                age: 0,
                g: a.g + 1,
                focal: false,
                food: 2.3,
                route: a.i,
                trust: 0.5,
                teacher: a.id,
                memory: [],
                journey: null,
              });
            }
            recordEvent(
              s,
              'forage',
              j.hit ? 'Ambush on the trail' : 'Feeding site reached',
              'Travel cost ' + j.cost + ' units. Food recovered 4 units.',
              'animal:' + w.sysId + ':' + a.id,
              { scale: 'surface', worldId: w.sysId, offsetSec: w.localSec },
            );
          }
        } else {
          a.focal = false;
          a.forecast = null;
        }
        if (a.food > 0) survivors.push(a);
        continue;
      }
      a.x = m.outcrop.clearingX;
      a.y = m.outcrop.clearingY;
      a.i = Math.round(a.y) * GRID_W + Math.round(a.x);
      const choice = deliberateGrazer(a, m, w);

      const pr = w.predators[0];
      const stillAtTrail = pr && Math.hypot(pr.x - (m.outcrop.ambushX - 3), pr.y - m.outcrop.ambushY) < 4.5;
      a.forecast.predatorActuallyThere = Boolean(stillAtTrail);
      a.forecast.wrong =
        (choice === 'cover' && !stillAtTrail) || (choice === 'direct' && Boolean(stillAtTrail));

      a.food -= 0.14;
      if (w.localSec >= 42) {
        const cost = choice === 'cover' ? 3 : 1;
        a.food -= cost;
        a.journey = {
          index: 0,
          cost,
          steps: structuredClone(choice === 'cover' ? a.forecast.pathB : a.forecast.pathA),
        };
      }
      if (choice === 'cover' && !stillAtTrail && !w.lastFalseAlarm && w.localSec >= 18) {
        w.lastFalseAlarm = {
          animalId: a.id,
          year: s.year,
          offsetSec: w.localSec,
          belief: a.forecast.belief,
          evidenceAgeSec: a.forecast.evidenceAgeSec,
        };
        onceEvent(
          s,
          'false_alarm',
          'A remembered threat',
          'The animal chose the long detour over a danger last detected ' +
            (a.forecast.evidenceAgeSec ?? 18) +
            ' s ago.',
          'animal:' + w.sysId + ':' + a.id,
          {
            parent: firstEvent(s, 'sense', w.sysId)?.id,
            scale: 'surface',
            worldId: w.sysId,
            offsetSec: w.localSec,
          },
        );
      }
      survivors.push(a);
      continue;
    }

    if (!dtYr) {
      survivors.push(a);
      continue;
    }
    // Non-focal animals forage continuously across the forest & trails.
    let best = a.i;
    let score = -1e6;
    for (const j of [a.i, ...m.neighbors[a.i]]) {
      if (m.elevation[j] < 0.25 || m.rockMask[j]) continue;
      const smell = (w.forest[j] || 0) * 0.65 + rand(s.seed, j, a.id, s.tick) * 0.5;
      const bonus = a.policy >= 1 && j === a.route ? a.trust * 0.35 : 0;
      if (smell + bonus > score) {
        score = smell + bonus;
        best = j;
      }
    }
    a.prev = a.i;
    a.i = best;
    const [nx, ny] = gridPos(best);
    a.x = nx;
    a.y = ny;
    a.age++;
    const food = Math.min(w.forest[best] || 0, 0.32);
    if (food > 0) w.forest[best] -= food;
    const upkeep = 0.28 + 0.018 * a.policy;
    a.food = Math.min(9, a.food + food * 2.0 - upkeep - 0.55 * w.ash);
    if (a.food <= 0 || a.age > 34 + rand(s.seed, a.id, 3) * 18) continue;
    if (a.policy >= 1 && food > 0.22) {
      a.route = best;
      a.trust = clamp(a.trust + 0.18);
    }
    const tutor = w.animals.find((b) => b !== a && b.trust > 0.5 && gridDist(a.i, b.i) < 4);
    if (!s.flags.isolated && tutor && a.trust < 0.36 && a.policy >= 1) {
      a.teacher = tutor.id;
      a.trust = 0.48;
      a.route = tutor.route;
      w.insight++;
      w.lastLesson = { from: tutor.id, to: a.id, patch: tutor.route, year: s.year };
      onceEvent(
        s,
        'teach',
        'Social learning',
        'A younger grazer copied a foraging path from an older one.',
        'animal:' + w.sysId + ':' + a.id,
        { parent: firstEvent(s, 'sense', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
      );
    }
    survivors.push(a);
    if (a.food > 5.4 && a.age >= 6 && survivors.length < 48) {
      a.food -= 2.3;
      const mut = rand(s.seed, a.id, s.tick, 83) < 0.15;
      survivors.push({
        ...a,
        id: w.nextId++,
        parent: a.id,
        g: a.g + 1,
        age: 0,
        food: 2.5,
        trust: 0,
        teacher: null,
        memory: [],
        forecast: null,
        focal: false,
        policy: mut ? (a.policy + 1) % 3 : a.policy,
      });
    }
  }
  w.animals = survivors.slice(0, 48);
  w.memoryCount = w.animals.filter((a) => a.trust > 0.45).length;
}

module.exports = {
  terrain,
  lineOfSightBlocked,
  createWorldState,
  stepWorldPrebiotic,
  stepTideAndEvolution,
  stepEcologyAndMinds,
  deliberateGrazer,
};
