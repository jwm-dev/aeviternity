// Unified Aeviternity 5 simulation engine.
// Connects flat LCDM expansion, Zel'dovich filaments, multi-star planetary disks,
// grazing orbits, continuous worlds, replicators, fallible planning minds,
// workshops/archives, self-modeling machines, divergent orbital copies,
// stellar collectors, and cosmic-scale mantling in one replayable state.
const {
  SCHEMA,
  Myr,
  Gyr,
  clamp,
  sampleCosmos,
  recordEvent,
  onceEvent,
  firstEvent,
  roundTripAnalysis,
} = require('./core');
const {
  samplePerturbationField,
  createCosmicRegions,
  createClouds,
  grazingPericenter,
  previewGrazingOrbit,
  previewGasCapture,
  stepStellar,
  cosmicMass,
} = require('./cosmos');
const {
  createWorldState,
  stepWorldPrebiotic,
  stepTideAndEvolution,
  stepEcologyAndMinds,
} = require('./biosphere');
const { evaluateWorkshopItinerary, COPY_LOADOUTS, PAYLOAD_BUDGET, stepSociety } = require('./society');
const { stepLocalInterstellar, stepCosmicMantling, evaluateMantle } = require('./mantle');
const { filterRecord, observeFrom, tape } = require('./record');

const actions = [
  'perturb_mode',
  'deflect_parcel',
  'dust',
  'graze_u',
  'divert_fracture',
  'inlet',
  'scramble',
  'disrupt_coop',
  'sterile',
  'impact',
  'clear_sightline',
  'predator_stays',
  'scramble_cues',
  'traveler_order',
  'east_store',
  'convention_shift',
  'lose_decoder',
  'archive',
  'isolate',
  'preserve',
  'copy_loadout',
  'hold_copy',
  'silence',
  'reserve',
  'prefer_far',
  'kill_hub',
];

function createState(seed = 816, options = {}) {
  const opts = {
    zYield: 1,
    origin: true,
    inherit: true,
    worldModel: true,
    recurrence: true,
    selfModel: true,
    persistence: true,
    centralized: false,
    ...options,
  };
  const s = {
    schema: SCHEMA,
    seed,
    options: opts,
    initialOptions: { ...opts },
    year: 0,
    tick: 0,
    dt: 0,
    cosmos: sampleCosmos(0),
    perturbation: samplePerturbationField(seed, 0.25),
    regions: createCosmicRegions(seed),
    clouds: createClouds(seed),
    parcel: null,
    ejectaShells: [],
    systems: [],
    worlds: {}, // key: sysId -> worldState (multiple worlds can exist simultaneously!)
    host: null,
    bursts: 0,
    nodes: [],
    flights: [],
    transmissions: [],
    traces: [],
    deliveries: [],
    receipts: {},
    losses: 0,
    collectorLedger: { intercepted: 0, work: 0, wasteHeat: 0 },
    ledger: { mined: 0, refined: 0, work: 0, spent: 0, lost: 0 },
    flags: {},
    events: [],
    ended: false,
    endReason: null,
  };
  recordEvent(s, 'birth', 'Expansion', 'Small differences in density grow under gravity.', 'sky', {
    scale: 'cosmic',
    basis: 'Expansion approximation',
  });
  return s;
}

function receipt(s, id, status, detail) {
  if (id) s.receipts[id] = { status, detail, year: s.year, tick: s.tick };
}

function worldRank(w) {
  return (
    (w.stations?.length ? 1e6 : 0) +
    (w.machines?.length ? 1e5 : 0) +
    (w.towns?.length ? 1e4 : 0) +
    (w.animals?.length ? 1e3 : 0) +
    (w.mat?.length || 0)
  );
}

function primaryWorld(s) {
  const list = Object.values(s.worlds || {});
  if (!list.length) return null;
  return list.sort((a, b) => {
    const dr = worldRank(b) - worldRank(a);
    if (dr !== 0) return dr;
    return a.sysId === s.host ? -1 : b.sysId === s.host ? 1 : a.sysId - b.sysId;
  })[0];
}

function apply(s, cmd) {
  if (!cmd || !cmd.kind) return;
  const k = cmd.kind;
  const p = cmd.params || {};
  const id = cmd.id;
  const w = p.worldId != null ? s.worlds[p.worldId] : primaryWorld(s);
  if (id && s.receipts[id]) return;
  if (p.worldId != null && !w) return receipt(s, id, 'rejected', 'Unknown world');
  if (
    w &&
    ![
      'perturb_mode',
      'deflect_parcel',
      'dust',
      'graze_u',
      'silence',
      'reserve',
      'prefer_far',
      'kill_hub',
    ].includes(k)
  ) {
    w.flags ??= {};
    s = { ...s, flags: w.flags };
  }

  if (k === 'perturb_mode') {
    const modeDelta = { index: p.index ?? 0, delta: clamp(p.delta ?? 0.08, -0.15, 0.15) };
    s.flags.modeDelta = modeDelta;
    s.perturbation = samplePerturbationField(s.seed, 0.25, modeDelta);
    if (s.year < 50e6) s.regions = createCosmicRegions(s.seed, modeDelta);
    recordEvent(
      s,
      'change',
      'Perturbation mode adjusted',
      'Conserved integrated mass across the initial field.',
      'sky',
      { scale: 'cosmic' },
    );
  } else if (k === 'deflect_parcel') {
    s.flags.parcelDvx = clamp(p.dvx ?? 0.24, -0.35, 0.35);
    recordEvent(
      s,
      'change',
      'Gas stream deflected',
      'Shear velocity shifted at the filament junction.',
      'parcel',
      { scale: 'cluster' },
    );
  } else if (k === 'dust') {
    s.options.zYield = 0;
    recordEvent(
      s,
      'change',
      'No stellar metal yield',
      'Heavy-element production disabled for this branch.',
      'sky',
      { scale: 'cluster' },
    );
  } else if (k === 'graze_u') {
    const sys = s.systems.find((x) => x.id === (p.sysId ?? s.host));
    const b = sys?.scattered?.[p.bodyId ?? 0];
    if (!b) return receipt(s, id, 'rejected', 'No scattered body');
    b.u = clamp(Number(p.u ?? b.uAlt), 0.72, 0.96);

    const rp = grazingPericenter(b.u, b.apocenter) / b.apocenter;
    recordEvent(
      s,
      'change',
      'Grazing trajectory selected',
      'Apocenter speed u = ' + b.u.toFixed(2) + ' (rₚ = ' + rp.toFixed(3) + ').',
      'planet:' + sys.id + ':1',
      { scale: 'system', worldId: sys.id },
    );
  } else if (k === 'divert_fracture') {
    if (!w) return receipt(s, id, 'rejected', 'No world');
    w.fractureDiverted = !w.fractureDiverted;
    recordEvent(
      s,
      'change',
      w.fractureDiverted ? 'Fracture diverted' : 'Channel restored',
      'Prebiotic wet/dry cycling rate altered.',
      'world:' + w.sysId,
      { scale: 'surface', worldId: w.sysId },
    );
  } else if (k === 'inlet') {
    if (!w) return receipt(s, id, 'rejected', 'No world');
    s.flags.closed = !s.flags.closed;
    recordEvent(
      s,
      'change',
      s.flags.closed ? 'Channel closed' : 'Channel reopened',
      'Pools separated from the main tidal flow.',
      'world:' + w.sysId,
      { scale: 'surface', worldId: w.sysId },
    );
  } else if (k === 'scramble') {
    if (!w) return receipt(s, id, 'rejected', 'No world');
    s.flags.scramble = !s.flags.scramble;
    recordEvent(
      s,
      'change',
      'Tidal cue scrambled',
      'Rhythmic timing decorrelated from actual water level.',
      'world:' + w.sysId,
      { scale: 'surface', worldId: w.sysId },
    );
  } else if (k === 'disrupt_coop') {
    s.flags.disruptCoop = !s.flags.disruptCoop;
    recordEvent(
      s,
      'change',
      s.flags.disruptCoop ? 'Collective exchange disrupted' : 'Cooperation restored',
      'Resource sharing between differentiated members altered.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'sterile') {
    if (!w) return receipt(s, id, 'rejected', 'No world');
    s.flags.sterile = true;
    w.mat = [];
    w.collectives = [];
    w.source = 0;
    recordEvent(
      s,
      'change',
      'Founding mat removed',
      'No active producers remain in this history.',
      'world:' + w.sysId,
      { scale: 'surface', worldId: w.sysId },
    );
  } else if (k === 'impact') {
    if (!w) return receipt(s, id, 'rejected', 'No world');
    w.ash = 1.0;
    w.animals = w.animals.filter((a) => a.focal || a.id % 4 === 0);
    w.mat = w.mat.filter((a) => a.id % 2 === 0);
    for (const key in w.forest) w.forest[key] *= 0.25;
    recordEvent(
      s,
      'change',
      'Impact darkens the sky',
      'Sunlight drops while ash settles.',
      'world:' + w.sysId,
      { scale: 'surface', worldId: w.sysId },
    );
  } else if (k === 'clear_sightline') {
    s.flags.clearSightline = !s.flags.clearSightline;
    recordEvent(
      s,
      'change',
      s.flags.clearSightline ? 'Obstacle lowered' : 'Rock occlusion restored',
      'The grazer can now observe whether the trail is clear.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'predator_stays') {
    s.flags.predatorStays = !s.flags.predatorStays;
    recordEvent(
      s,
      'change',
      s.flags.predatorStays ? 'Predator remains' : 'Predator departs',
      'Altered predator movement along the trail.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'scramble_cues') {
    s.flags.scrambleCues = !s.flags.scrambleCues;
    recordEvent(
      s,
      'change',
      'Disturbance cues scrambled',
      'Sensory confidence no longer tracks prior sighting.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'traveler_order') {
    s.flags.travelerWestFirst = p.order ? p.order === 'west_first' : !s.flags.travelerWestFirst;
    recordEvent(
      s,
      'change',
      s.flags.travelerWestFirst ? 'Specialist visits West first' : 'Specialist visits East first',
      'Itinerary order determines whether material remains for testing.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'east_store') {
    s.flags.eastStore = !s.flags.eastStore;
    recordEvent(
      s,
      'change',
      'East reserves material',
      'Storage spends food labor to keep the later testing window open.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'convention_shift') {
    s.flags.conventionShift = !s.flags.conventionShift;
    recordEvent(
      s,
      'change',
      'Receiver convention shifted',
      'Same signal token, different local referent.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'lose_decoder') {
    s.flags.loseDecoder = true;
    if (w) {
      w.decoderAlive = false;
      for (const t of w.towns) t.procedures = t.procedures.filter((x) => x !== 'D');
    }
    recordEvent(
      s,
      'change',
      'The decoder is lost',
      'Inscribed monuments stand intact, yet no reader can decode them.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'archive') {
    s.flags.archiveLost = true;
    if (w) w.archive = [];
    recordEvent(
      s,
      'change',
      'External records lost',
      'Stored observations are no longer available to machines.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'isolate') {
    s.flags.isolated = !s.flags.isolated;
    recordEvent(
      s,
      'change',
      s.flags.isolated ? 'Crossings isolated' : 'Routes reopened',
      'Exchange and demonstration between groups changed.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'preserve') {
    s.flags.solar = !s.flags.solar;
    recordEvent(
      s,
      'change',
      'Energy mix shifted',
      'Solar collection prioritized over stored carbon.',
      'world:' + (w?.sysId ?? 0),
      { scale: 'surface' },
    );
  } else if (k === 'copy_loadout') {
    if (COPY_LOADOUTS[p.loadout]) {
      s.flags.copyLoadout = p.loadout;
      recordEvent(
        s,
        'change',
        'Outbound payload selected',
        COPY_LOADOUTS[p.loadout].label,
        'station:' + (w?.sysId ?? 0),
        { scale: 'orbital' },
      );
    }
  } else if (k === 'hold_copy') {
    s.flags.holdCopy = !s.flags.holdCopy;
  } else if (k === 'silence') {
    s.flags.quiet = !s.flags.quiet;
    recordEvent(
      s,
      'change',
      s.flags.quiet ? 'Transmissions suspended' : 'Transmissions resumed',
      'Outgoing beacons and planning broadcasts changed.',
      'sky',
      { scale: 'cosmic' },
    );
  } else if (k === 'reserve') {
    s.flags.hold = !s.flags.hold;
    recordEvent(
      s,
      'change',
      s.flags.hold ? 'Expansion held' : 'Expansion resumed',
      'Launch energy kept local.',
      'sky',
      { scale: 'cosmic' },
    );
  } else if (k === 'prefer_far') {
    s.flags.preferFar = !s.flags.preferFar;
    recordEvent(
      s,
      'change',
      s.flags.preferFar ? 'One-way target selected' : 'Round-trip target selected',
      'High-gain window pointed at ' + (s.flags.preferFar ? '9.0 Gly' : '6.0 Gly'),
      'region:7',
      { scale: 'cosmic', region: 7 },
    );
  } else if (k === 'kill_hub') {
    s.flags.killHub = true;
    for (const r of s.regions) {
      if (r.plannerMode === 'centralized' || p.forceAll) {
        r.hubAlive = false;
        r.plannerMode = 'centralized';
        r.forecast = null;
      }
    }
    recordEvent(
      s,
      'change',
      'Central hub lost',
      'Existing collectors and scheduled relays continue without new forecasts.',
      'region:7',
      { scale: 'cosmic', region: 7 },
    );
  } else {
    return receipt(s, id, 'rejected', 'Unknown action: ' + k);
  }
  receipt(s, id, 'applied', k);
}

// grazing encounters, flights, and cosmic transmissions without accelerating local biology!).
function nextDt(s) {
  const w = primaryWorld(s);
  const y = s.year;
  let dt;
  if (y < 0.001)
    return (
      ([1e-20, 1e-16, 1e-13, 1e-11, 1e-9, 1e-7, 6e-6, 2e-5, 1e-4, 0.001].find((x) => x > y * 1.01) || 0.001) -
      y
    );
  else if (y < 0.38 * Myr) dt = Math.max(0.01, y * 2.8);
  else if (y < 140 * Myr) dt = Math.max(0.5 * Myr, y * 0.68);
  else if (s.host === null) dt = 160 * Myr;
  else if (!s.systems.length) dt = y > 2 * Gyr ? 160 * Myr : 6 * Myr;
  else if (!w) dt = 12 * Myr;
  else if (s.systems.every((x) => x.retired) && !s.nodes.length) dt = 320 * Myr;
  else if (!firstEvent(s, 'ocean')) dt = y - w.born > 1.5 * Gyr ? 120 * Myr : 22 * Myr;
  else if (!firstEvent(s, 'life')) dt = 45 * Myr;
  else if (!firstEvent(s, 'sense')) dt = 48 * Myr;
  else if (!s.nodes.length && w?.stalled > 80) dt = 80 * Myr;
  else if (!firstEvent(s, 'village')) dt = 1.6 * Myr;
  else if (!firstEvent(s, 'machine')) dt = 1200;
  else if (!firstEvent(s, 'orbit')) dt = 80;
  else if (!s.nodes.length) dt = 40;
  else if (!s.deliveries.length && s.flights.length) dt = 180;
  else if (!s.regions[7].bornAt) dt = 2 * Myr;
  else if (s.year - s.regions[7].bornAt < 150e6) dt = 12 * Myr;
  else if (s.regions.filter((r) => r.activity > 0.05).length < 6) dt = 160 * Myr;
  else dt = 320 * Myr;

  // Subdivide for exact physical events (supernovae, local flights, cosmic arrivals).
  for (const a of s.clouds) {
    if (a.sun && a.sun.end > y && a.systemId !== null) dt = Math.min(dt, a.sun.end - y);
    if (a.star && a.star.end > y) dt = Math.min(dt, a.star.end - y);
  }
  for (const f of s.flights) {
    if (f.due > y) dt = Math.min(dt, f.due - y);
  }

  if (s.transmissions.length) {
    for (const tr of s.transmissions) {
      if (!tr.delivered && tr.arriveAt > y) dt = Math.min(dt, tr.arriveAt - y);
    }
  }
  return Math.min(50 * Gyr - y, Math.max(1e-6, dt));
}

function stepSystem(s, commands = []) {
  if (s.ended) return summarize(s);
  for (const c of commands) apply(s, c);

  // Resolve encounters on a separate seconds clock. At billion-year ages,
  // adding six seconds to a double would lose precision.
  const local = Object.values(s.worlds).find((w) => w.animals.some((a) => a.focal) && w.localSec < 72);
  if (local) {
    s.dt = 0;
    s.tick++;
    const pl = s.systems.find((x) => x.id === local.sysId).planets[local.planetId];
    stepEcologyAndMinds({ ...s, flags: (local.flags ??= {}) }, local, pl, 0);
    return summarize(s);
  }
  s.dt = nextDt(s);
  s.year += s.dt;
  s.tick++;
  s.cosmos = sampleCosmos(s.year);
  const era = {
    symmetry: ['Hot plasma', 'The first time samples extrapolate the expansion model.'],
    confinement: ['Protons and neutrons', 'Quarks bind as the plasma cools.'],
    nucleosynthesis: ['The first nuclei', 'Some protons and neutrons bind into helium.'],
    plasma: ['An opaque sky', 'Free electrons scatter light.'],
  }[s.cosmos.era];
  if (era) onceEvent(s, s.cosmos.era, ...era, 'sky', { scale: 'cosmic' });

  if (s.year < 500 * Myr) {
    const g = clamp(Math.log10(1 + s.year / 1e4) / 4.2, 0.05, 1.0);
    s.perturbation = samplePerturbationField(s.seed, g, s.flags.modeDelta || null);
  }

  stepStellar(s);

  for (const sys of s.systems) {
    const pl = sys.planets[1];
    if (!pl || sys.id in s.worlds) continue;
    if (sys.primary || (pl.water > 0.14 && pl.temp < 420 && Object.keys(s.worlds).length < 4)) {
      const world = createWorldState(s, sys.id, pl);
      world.nextSeason = s.year;
      world.startTick = s.tick;
      s.worlds[sys.id] = world;
      pl.worldId = sys.id;
    }
  }

  for (const worldId of Object.keys(s.worlds)) {
    const w = s.worlds[worldId];
    const sys = s.systems.find((x) => x.id === Number(worldId));
    const pl = sys?.planets?.[w.planetId];
    if (!pl || w.extinct) continue;
    const view = { ...s, flags: (w.flags ??= {}) };
    if (w.nextSeason === undefined || s.year + 1e-5 >= w.nextSeason) {
      w.ash *= 0.65;
      const liquid = stepWorldPrebiotic(view, w, pl, s.dt);
      if (liquid) {
        if (!view.flags.sterile && w.mat.length) stepTideAndEvolution(view, w, pl);
      } else if (w.mat.length) {
        w.source = 0;
        w.mat = w.mat.filter((a) => a.id % 3 !== 0);
      }
      if (firstEvent(s, 'air', w.sysId)) stepEcologyAndMinds(view, w, pl, s.dt);
      if (w.animals.length || w.towns.length) {
        const m = require('./biosphere').terrain(s.seed, w.sysId);
        stepSociety(view, w, pl, m);
      }
      // Once interstellar flights insert extra ticks, keep local biology strictly paced
      if (s.nodes.length) w.nextSeason = s.year + 1e5;
    }
  }

  const pw = primaryWorld(s);
  if (pw) {
    const stage = worldRank(pw);
    pw.stalled = stage === pw.stage ? (pw.stalled || 0) + 1 : 0;
    pw.stage = stage;
  }
  const anchor = s.nodes[0] ? s.worlds[s.nodes[0].site] : pw;
  if (anchor?.stations[0]?.launched) stepLocalInterstellar(s, anchor);
  stepCosmicMantling(s);

  if (s.year >= 50 * Gyr) {
    s.ended = true;
    s.endReason = 'No further events in the modeled interval (50 Gyr)';
    recordEvent(s, 'limit', 'Modeled interval complete', s.endReason, 'sky', { scale: 'cosmic' });
  } else if (s.tick >= 6000) {
    s.ended = true;
    s.endReason = 'Simulation paused for storage (6,000 observations)';
    recordEvent(s, 'limit', 'Storage horizon reached', s.endReason, 'sky', { scale: 'cosmic' });
  }
  return summarize(s);
}

function runTicks(s, count) {
  for (let i = 0; i < count && !s.ended; i++) stepSystem(s);
  return s;
}

function generateChoices(s, targetRef = null) {
  const choice = alternatives(s, targetRef);
  const world = s.worlds[targetRef?.worldId] || primaryWorld(s);
  for (const p of choice.paths)
    if (p.action && world) p.action.params = { ...p.action.params, worldId: world.sysId };
  return choice;
}
function alternatives(s, targetRef) {
  const kind = targetRef?.kind || '';
  const w = s.worlds[targetRef?.worldId] || primaryWorld(s);
  const flags = w?.flags || {};
  const two = (title, a, b, action) => ({
    title,
    paths: [
      { label: a, id: 'A', action: null },
      { label: b, id: 'B', action: { kind: action } },
    ],
  });
  if (kind === 'site')
    return two(
      'Departures',
      'Keep current policy',
      s.flags.hold ? 'Allow launches' : 'Retain fuel locally',
      'reserve',
    );
  if (s.regions[7].activity && (!kind || kind === 'region')) {
    const home = s.regions[7];
    if (home.charge >= 0.65 && home.autonomous) {
      const paths = [6, 9].map((d, i) => {
        const rt = roundTripAnalysis(s.year, d);
        return {
          id: i ? 'B' : 'A',
          label:
            d + ' Gly · ' + (rt.canReturn ? 'reply possible' : rt.canArrive ? 'one way' : 'out of reach'),
          targetId: i ? 13 : 10,
          canReturn: rt.canReturn,
          action: Boolean(i) === Boolean(s.flags.preferFar) ? null : { kind: 'prefer_far' },
        };
      });
      if (paths[0].canReturn || roundTripAnalysis(s.year, 9).canArrive)
        return {
          title: 'High-gain transmission',
          paramLabel: 'Reach if sent now. The horizon shrinks while the array charges.',
          paths,
        };
    }
    return two(
      'Radio traffic',
      s.flags.quiet ? 'Keep transmitters off' : 'Keep sending',
      s.flags.quiet ? 'Resume sending' : 'Turn off transmitters',
      'silence',
    );
  }
  if (s.nodes.length && (!kind || kind === 'cloud' || kind === 'system'))
    return two('Interstellar flight', 'Continue', 'Change launch policy', 'reserve');
  // Early cosmic perturbation mode choice
  if (!firstEvent(s, 'clear')) {
    return {
      title: 'Primordial density field',
      paramLabel: 'Allowed perturbation mode (mass conserved)',
      paths: [
        { id: 'A', label: 'Current mode amplitude', action: null },
        {
          id: 'B',
          label: 'Shift mode Δ = +0.08',
          action: { kind: 'perturb_mode', params: { index: 0, delta: 0.08 } },
        },
      ],
    };
  }

  if ((kind === 'parcel' || s.host === null) && s.parcel && !s.parcel.resolved) {
    return previewGasCapture(s);
  }

  if (
    kind === 'scattered' ||
    (s.systems.length && !w?.mat?.length && !s.systems[0]?.scattered?.[0]?.crossed)
  ) {
    const sysId = targetRef?.sysId ?? s.systems[0].id;
    const p = previewGrazingOrbit(s, sysId, 0);
    if (p) return p;
  }

  if (w && !w.extinct && !w.mat.length) {
    return {
      title: 'Hydrothermal fracture',
      paramLabel: 'Drainage geometry between compartments',
      paths: [
        { id: 'A', label: 'Current wet/dry interval', action: null },
        {
          id: 'B',
          label: w.fractureDiverted ? 'Restore basin drainage' : 'Divert fracture flow',
          action: { kind: 'divert_fracture' },
        },
      ],
    };
  }
  if (w?.mat.length && !w.animals.length && !w.towns.length)
    return two(
      'Nutrient transfer',
      'Keep current exchange',
      flags.disruptCoop ? 'Restore exchange' : 'Separate colonies',
      'disrupt_coop',
    );

  if (
    w?.animals?.some((a) => a.focal && !a.journey) &&
    (kind === 'animal' || kind === 'predator' || kind === 'rock' || !w.towns.length)
  ) {
    return {
      title: 'Sightline at the rock',
      paramLabel: 'Earlier observation opportunity',
      paths: [
        {
          id: 'A',
          label: flags.clearSightline ? 'Keep clear sightline' : 'Keep rock occlusion',
          action: null,
        },
        {
          id: 'B',
          label: flags.clearSightline ? 'Restore rock occlusion' : 'Lower the rock',
          action: { kind: 'clear_sightline' },
        },
      ],
    };
  }

  if (w?.travelers?.[0]?.period === 1) {
    const eFirst = evaluateWorkshopItinerary('east_first', Boolean(w.towns[1]?.storedMaterial));
    const wFirst = evaluateWorkshopItinerary('west_first', Boolean(w.towns[1]?.storedMaterial));
    return {
      title: 'Specialist itinerary',
      paramLabel: 'Which workshop is visited in period 1',
      paths: [
        {
          id: 'A',
          label: 'Visit the pump maker first',
          detail: eFirst.target,
          action: { kind: 'traveler_order', params: { order: 'east_first' } },
        },
        {
          id: 'B',
          label: 'Visit the valve maker first',
          detail: wFirst.target,
          action: { kind: 'traveler_order', params: { order: 'west_first' } },
        },
      ],
    };
  }

  if (w?.stations?.length && !w.stations[0].launched && (!kind || kind === 'station')) {
    return {
      title: 'Outbound payload (12 units)',
      paramLabel: 'What fits after propulsion & shielding',
      paths: [
        {
          id: 'A',
          label: 'Process + full archive + terminal (12)',
          action: { kind: 'copy_loadout', params: { loadout: 'archived' } },
        },
        {
          id: 'B',
          label: 'Process + fabrication + compact (11)',
          action: { kind: 'copy_loadout', params: { loadout: 'independent' } },
        },
      ],
    };
  }
  if (w?.towns.length) {
    if (kind === 'town' && w.travelers[0]?.period === 3)
      return two(
        'Crossing signal',
        'Keep the shared signal',
        'Change the eastern signal',
        'convention_shift',
      );
    if (kind === 'machine')
      return two('Maintenance', 'Keep the archive', 'Disconnect external records', 'archive');
    if (w.travelers[0]?.period === 2)
      return two('East workshop', 'Use stock now', 'Store stock for later', 'east_store');
    if (w.machines.length) return two('Machine training', 'Keep records', 'Remove records', 'archive');
    return two('Training records', 'Keep readers', 'Lose the decoder', 'lose_decoder');
  }
  if (w?.animals.length) return two('Habitat', 'Keep canopy', 'Ash from an impact', 'impact');
  if (!s.systems.length && !s.bursts)
    return two('Stellar ejecta', 'Keep heavy elements', 'Remove metal yield', 'dust');
  // Default honest constraint response
  return {
    title: 'No competing local path',
    paramLabel: 'Paths are already fixed at this instant.',
    paths: [],
  };
}

function summarize(s) {
  const w = primaryWorld(s);
  const mantle = evaluateMantle(s);
  return {
    tick: s.tick,
    year: s.year,
    Tcmb: s.cosmos.Tcmb,
    era: s.cosmos.era,
    bursts: s.bursts,
    systems: s.systems.length,
    rocky: s.clouds.filter((c) => c.rocks >= 0.11).length,
    worlds: Object.keys(s.worlds).length,
    mat: w?.mat.length || 0,
    collectives: w?.collectives.length || 0,
    oxygen: w?.oxygen || 0,
    canopy: w?.biomass || 0,
    animals: w?.animals.length || 0,
    everLived: Boolean(firstEvent(s, 'life')),
    inhabited: s.regions[7].population?.active || 0,
    hasFalseAlarm: Boolean(w?.lastFalseAlarm),
    towns: w?.towns.length || 0,
    population: w?.population || 0,
    records: w?.archive.length || 0,
    machines: w?.machines.length || 0,
    repairs: w?.machines[0]?.repairs || 0,
    minds: w?.minds.length || 0,
    nodes: s.nodes.filter((n) => n.alive).length,
    flights: s.flights.length,
    activeRegions: s.regions.filter((r) => r.activity > 0.05).length,
    autonomousRegions: s.regions.filter((r) => r.plannerMode === 'autonomous').length,
    transmissions: s.transmissions.length,
    mantle,
  };
}

module.exports = {
  SCHEMA,
  actions,
  createState,
  nextDt,
  apply,
  stepSystem,
  runTicks,
  summarize,
  primaryWorld,
  generateChoices,
  evaluateMantle,
  cosmicMass,
  observeFrom,
  filterRecord,
  tape,
};
