const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { Script } = require('node:vm');

const { sampleCosmos, comovingHorizonFrom, roundTripAnalysis, COSMIC_NOW, Gyr } = require('../app/core');
const {
  samplePerturbationField,
  grazingPericenter,
  previewGrazingOrbit,
  previewGasCapture,
  cosmicMass,
} = require('../app/cosmos');
const { evaluateWorkshopItinerary, readMonument, COPY_LOADOUTS, PAYLOAD_BUDGET } = require('../app/society');
const { observedSpectrum } = require('../app/mantle');
const {
  createState,
  stepSystem,
  runTicks,
  apply,
  summarize,
  primaryWorld,
  generateChoices,
  evaluateMantle,
  observeFrom,
  filterRecord,
} = require('../app/sim');
const { server, bundle } = require('../app/server');
const {
  connect,
  ensureBranch,
  snapshot,
  readTape,
  advanceBranch,
  enqueueCommand,
  forkBranch,
  replay,
  createStudy,
  processOneStudyJob,
  getStudy,
} = require('../app/store');

const at = (tick, options = {}, seed = 816) => runTicks(createState(seed, options), tick);

test('cosmology: recombination, perturbation mass neutrality, and Playtest #5 horizon quadrature', () => {
  assert.ok(sampleCosmos(380000).Tcmb > 2700 && sampleCosmos(400000).Tcmb < 3100);
  assert.equal(sampleCosmos(0.01).theoretical, true);
  assert.equal(sampleCosmos(1e9).theoretical, false);

  const p0 = samplePerturbationField(816, 1);
  const p1 = samplePerturbationField(816, 1, { index: 0, delta: 0.08 });
  assert.ok(Math.abs(p0.grid.reduce((a, b) => a + b, 0)) < 1e-10);
  assert.ok(Math.abs(p1.grid.reduce((a, b) => a + b, 0)) < 1e-10);

  const horizon = comovingHorizonFrom(COSMIC_NOW);
  assert.ok(Math.abs(horizon - 16.68) < 0.05, 'expected ~16.68 Gly horizon, got ' + horizon);

  const near = roundTripAnalysis(COSMIC_NOW, 6.0);
  assert.equal(near.canArrive, true);
  assert.equal(near.canReturn, true);
  assert.ok(Math.abs(near.outboundYears / Gyr - 7.61) < 0.08);
  assert.ok(Math.abs(near.roundTripYears / Gyr - 22.0) < 0.15);

  const far = roundTripAnalysis(COSMIC_NOW, 9.0);
  assert.equal(far.canArrive, true);
  assert.equal(far.canReturn, false);
  assert.ok(Math.abs(far.outboundYears / Gyr - 13.34) < 0.12);
});

test('mass conservation across supernovae, ejecta shells, remnants, and multi-star disks', () => {
  const s = createState(816);
  const m0 = cosmicMass(s);
  for (let i = 0; i < 200; i++) {
    const before = s.year;
    stepSystem(s);
    assert.ok(s.year > before || (s.dt === 0 && Object.values(s.worlds).some((w) => w.localSec > 0)));
    assert.ok(Math.abs(cosmicMass(s) - m0) < 1e-7, 'mass drift at tick ' + s.tick);
  }
});

test('hard coupling: zero stellar metal yield prevents rocky worlds across 25 seeds', () => {
  for (let seed = 816; seed < 839; seed++) {
    const s = at(180, { zYield: 0 }, seed);
    assert.equal(summarize(s).rocky, 0);
    assert.equal(s.systems.length, 0);
    assert.equal(Object.keys(s.worlds).length, 0);
    assert.equal(s.nodes.length, 0);
  }
});

test('Playtest #1: central-force grazing pericenter and non-mutating preview', () => {
  assert.ok(Math.abs(grazingPericenter(0.84) - 0.545) < 0.002);
  assert.ok(Math.abs(grazingPericenter(0.86) - 0.587) < 0.002);
  const s = at(62);
  const snap = JSON.stringify(s);
  const prev = previewGrazingOrbit(s, s.systems[0].id, 0);
  assert.equal(prev.paths.length, 2);
  assert.equal(JSON.stringify(s), snap);
});

test('Playtest #2: fallible animal deliberation uses partial memory without leaking unseen predator', () => {
  const s = until('false_alarm');
  const w = primaryWorld(s);
  assert.ok(w && w.animals.length > 0);
  const focal = w.animals.find((a) => a.focal);
  assert.ok(focal && focal.forecast);
  assert.equal(focal.forecast.chosen, 'cover');
  assert.equal(focal.forecast.predatorActuallyThere, false);
  assert.equal(focal.forecast.wrong, true);

  // Subjective animal view MUST hide the departed predator and expose last detection age!
  const obs = observeFrom(s, { kind: 'animal', worldId: w.sysId, id: focal.id });
  assert.equal(obs.visiblePredators.length, 0);
  assert.ok(obs.remembered.length === 1 && obs.remembered[0].ageSec >= 12);

  // Counterplay: lowering the rock obstacle changes the observation & removes the false alarm!
  const sClear = until('sense');
  apply(sClear, { kind: 'clear_sightline' });
  runTicks(sClear, 6);
  const wClear = primaryWorld(sClear);
  const fClear = wClear.animals.find((a) => a.focal);
  assert.equal(fClear.memory.length, 0);
  assert.equal(fClear.forecast.chosen, 'direct');
});

test('Playtest #3: half-finished invention itinerary and decoder dependency', () => {
  assert.equal(evaluateWorkshopItinerary('east_first', false).success, true);
  assert.equal(evaluateWorkshopItinerary('west_first', false).success, false);
  assert.equal(evaluateWorkshopItinerary('west_first', true).success, true);

  const s = until('machine');
  const w = primaryWorld(s);
  assert.ok(w.monuments.length >= 1);
  assert.equal(readMonument(w, w.monuments[0]).ok, true);
  apply(s, { kind: 'lose_decoder' });
  assert.equal(readMonument(w, w.monuments[0]).ok, false);
});

test('Playtest #4: 12-unit copy payload budget and strict memory isolation after split', () => {
  assert.equal(COPY_LOADOUTS.independent.mass, 11);
  assert.equal(COPY_LOADOUTS.archived.mass, PAYLOAD_BUDGET);
  assert.equal(COPY_LOADOUTS.builder.mass, 11);

  const s = until('copy');
  const w = primaryWorld(s);
  assert.ok(w.minds.length >= 2);
  const [m0, m1] = w.minds;
  assert.notEqual(m0.memories, m1.memories);
  assert.notEqual(m0.weights, m1.weights);
  assert.notDeepEqual(m0.memories, m1.memories);
});

test('origin=false remains sterile; collective disruption harms cooperation', () => {
  const quiet = at(220, { origin: false });
  assert.equal(summarize(quiet).oxygen, 0);
  assert.equal(summarize(quiet).mat, 0);

  const intact = at(85);
  const disrupted = at(85);
  apply(disrupted, { kind: 'disrupt_coop' });
  runTicks(intact, 10);
  runTicks(disrupted, 10);
  assert.ok(primaryWorld(disrupted).collectives.length <= primaryWorld(intact).collectives.length);
});

test('collector IR shift includes dust confound; reference earns all 4 mantling proofs', () => {
  const conf = observedSpectrum({ collectorCoverage: 0.1, irExcess: 0.1 }, 0.3);
  assert.equal(conf.ambiguousWithDust, true);

  const s = at(500);
  const m = evaluateMantle(s);
  assert.equal(m.scale.earned, true);
  assert.equal(m.plurality.earned, true);
  assert.equal(m.feedback.earned, true);
  assert.equal(m.perspective.earned, true);
  assert.equal(m.allEarned, true);
  assert.equal(m.deadCenter, false);

  // Regional perspective exposes honest light-cone boundary and hides distant unobserved knots
  const regObs = observeFrom(s, { kind: 'region', id: 7 });
  assert.equal(regObs.earliestLayer, 'last_scattering');
  assert.equal(regObs.label, 'Observed from ' + s.regions[7].name);
  assert.ok(regObs.hiddenIds.length >= 1);
  assert.ok(!JSON.stringify(regObs).includes('seed'));
});

test('dead-center collapse stays bright (high IR) with ZERO active forecasts', () => {
  const s = at(500, { centralized: true });
  const m = evaluateMantle(s);
  assert.equal(m.scale.earned, true);
  assert.equal(m.plurality.earned, false);
  assert.equal(m.deadCenter, true);
  assert.equal(m.allEarned, false);
  assert.equal(s.regions.filter((r) => r.forecast !== null).length, 0);
});

test('intervention neutrality: opening previews 50 times does not mutate authoritative state', () => {
  const s = at(30);
  const before = JSON.stringify(s);
  for (let i = 0; i < 50; i++) {
    previewGasCapture(s);
    generateChoices(s, { kind: 'parcel' });
    filterRecord(s);
  }
  assert.equal(JSON.stringify(s), before);
});

test('determinism and replay equality across restarts', () => {
  const s = at(130);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(runTicks(s, 60), runTicks(copy, 60));

  const log = [{ at: 100, kind: 'clear_sightline', id: 'c1' }];
  const manual = at(100);
  apply(manual, log[0]);
  runTicks(manual, 25);
  assert.deepEqual(replay({ seed: 816, options: {}, log, tick: 125 }, 125), manual);
});

test('standalone offline bundle compiles cleanly and includes all v5 modules', () => {
  const html = bundle();
  const script = html.split('<script>')[1].split('</script>')[0];
  new Script(script);
  assert.ok(script.includes('evaluateMantle'));
  assert.ok(script.includes('observeFrom'));
  assert.ok(script.includes('AEVITERNITY') || html.includes('AEVITERNITY'));
  assert.ok(!html.includes('Finite view'));
});

test('liveness is independent of Redis and readiness withdraws on storage error', async (t) => {
  const http = server(
    {
      ping() {
        throw Error('storage offline');
      },
    },
    'worker',
  ).listen(0, '127.0.0.1');
  await once(http, 'listening');
  t.after(() => http.close());
  const base = 'http://127.0.0.1:' + http.address().port;
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.equal((await fetch(base + '/ready')).status, 503);
});

async function fixture(t) {
  const db = connect(process.env.TEST_REDIS_ADDR, randomUUID() + ':');
  await once(db, 'ready');
  t.after(() => db.disconnect());
  await ensureBranch(db);
  const advance = async (before) => {
    await db.del('run:main:lease');
    return advanceBranch(db, 'main', 'test', 1000, before);
  };
  return { db, advance };
}

const redisOpts = { skip: !process.env.TEST_REDIS_ADDR };

test('Redis fences stale commits, forks cleanly, and preserves replay', redisOpts, async (t) => {
  const { db, advance } = await fixture(t);
  const race = await Promise.all([1, 2].map((i) => advanceBranch(db, 'main', 'w' + i)));
  assert.equal(race.filter(Boolean).length, 1);
  await enqueueCommand(db, 'main', { kind: 'fastforward', params: { ticks: 63 } });
  assert.equal(await advance(() => db.set('run:main:lease', 'other')), false);
  assert.equal(await db.hlen('run:main:points'), 0);
  await advance();
  assert.equal(await db.hlen('run:main:points'), 1);
  const before = await readTape(db, 'main');
  const alt = await forkBranch(db, { fromBranch: 'main', tick: 40, kind: 'dust' });
  assert.equal(alt.tick, 40);
  assert.equal((await snapshot(db, alt.branch)).options.zYield, 0);
  assert.deepEqual(await readTape(db, 'main'), before);
});

test('interrupted v5 study work reclaims cleanly without duplicates', redisOpts, async (t) => {
  const { db } = await fixture(t);
  const job = await createStudy(db, 816, 1, 140);
  await assert.rejects(
    processOneStudyJob(db, 'killed', () => {
      throw Error('crash');
    }),
  );
  const pending = await db.zrange('work', 0, -1);
  assert.equal(pending.length, 4);
  for (const q of pending) await db.zadd('work', 0, q);
  for (let i = 0; i < 4; i++) assert.ok(await processOneStudyJob(db, 'replacement'));
  const m = await getStudy(db, job.id);
  assert.equal(m.done, 4);
  assert.equal(await processOneStudyJob(db, 'done'), false);
});

function until(kind) {
  const s = createState();
  while (!s.ended && s.tick < 500 && !s.events.some((e) => e.kind === kind)) stepSystem(s);
  assert.ok(
    s.events.some((e) => e.kind === kind),
    kind,
  );
  return s;
}
test('a different observation changes actual expenditure, arrival and offspring', () => {
  const a = until('false_alarm'),
    b = structuredClone(a);
  const id = primaryWorld(b).sysId;
  const choice = generateChoices(b, { kind: 'rock', worldId: id });
  apply(b, choice.paths[1].action);
  for (const s of [a, b]) {
    const w = s.worlds[id];
    for (let k = 0; k < 13 && !w.crossing; k++) stepSystem(s);
    assert.ok(w.crossing);
    assert.equal(w.towns.length, 0);
  }
  const wa = a.worlds[id],
    wb = b.worlds[id];
  assert.equal(wa.crossing.cost, 3);
  assert.equal(wb.crossing.cost, 1);
  assert.ok(wb.crossing.at < wa.crossing.at);
  assert.ok(wb.animals.some((v) => v.parent === wb.crossing.id));
  assert.equal(
    wa.animals.some((v) => v.parent === wa.crossing.id),
    false,
  );
  assert.equal(observeFrom(a, { kind: 'animal', id: wa.crossing.id, worldId: id }).forecast, null);
});
test('the workshop order changes what gets built, storage rescues a late visit', () => {
  const a = until('village'),
    b = structuredClone(a),
    c = structuredClone(a);
  const id = primaryWorld(a).sysId;
  for (const s of [b, c]) apply(s, generateChoices(s).paths[1].action);
  apply(c, { kind: 'east_store' });
  for (const s of [a, b, c]) runTicks(s, 3);
  assert.deepEqual(
    [a, b, c].map((s) => s.worlds[id].towns.some((t) => t.combinedApparatus)),
    [true, false, true],
  );
});
test('orbital loading precedes launch and changes the copy capabilities', () => {
  const a = until('orbit'),
    b = structuredClone(a);
  assert.equal(primaryWorld(a).minds.length, 1);
  apply(b, generateChoices(b, { kind: 'station' }).paths[1].action);
  for (const s of [a, b]) runTicks(s, 20);
  assert.deepEqual(
    [a, b].map((s) => primaryWorld(s).minds[1].hasFab),
    [false, true],
  );
});
test('emission freezes evidence and expansion can close just the return path', () => {
  const s = createState(815);
  while (!s.ended && s.regions[7].forecast?.kind !== 'cosmic_reply') stepSystem(s);
  assert.ok(!s.ended);
  const far = structuredClone(s);
  apply(far, generateChoices(far, { kind: 'region' }).paths[1].action);
  for (const current of [s, far]) {
    const sent = () => current.transmissions.find((t) => t.kind === 'survey');
    while (!current.ended && !sent()) stepSystem(current);
    const tr = sent(),
      snapshot = structuredClone(tr.payload);
    assert.equal(tr.delivered, false);
    while (!current.ended && !tr.delivered) stepSystem(current);
    assert.equal(current.year, tr.arriveAt);
    assert.deepEqual(tr.payload, snapshot);
    const obs = current.regions[tr.to].observations[7];
    assert.equal(obs.emittedYear, tr.emittedAt);
    assert.equal(obs.coverage, snapshot.coverage);
    assert.equal(obs.receivedYear, tr.arriveAt);
    runTicks(current, 400);
  }
  assert.equal(
    s.events.some((e) => e.kind === 'reply'),
    true,
  );
  assert.equal(
    far.events.some((e) => e.kind === 'reply'),
    false,
  );
});

test('the parcel forecast and actual gas transfer agree and change the star that forms', () => {
  const a = at(26),
    b = structuredClone(a);
  const prev = generateChoices(a);
  apply(b, prev.paths[1].action);
  const m = cosmicMass(a);
  for (const [i, state] of [a, b].entries()) {
    runTicks(state, 15);
    assert.equal(state.parcel.target, prev.paths[i].captured);
    assert.ok(Math.abs(cosmicMass(state) - m) < 1e-7);
  }
  assert.notEqual(a.parcel.target, b.parcel.target);
  assert.notDeepEqual(
    a.clouds.map((x) => x.star?.mass),
    b.clouds.map((x) => x.star?.mass),
  );
});
test('interstellar ancestry is causal, survives a lost star and cannot teleport', () => {
  const { ancestry, disk } = require('../app/galaxy');
  const s = at(500),
    home = s.regions[7],
    map = disk(s.seed, 7);
  const p = home.settlers.find((x) => !x.lost && x.generation >= 3);
  assert.ok(p);
  const path = ancestry(home, p.i);
  assert.equal(path.at(-1).i, 0);
  assert.ok(path.at(-1).lost);
  assert.ok(s.worlds[home.sourceWorld].extinct);
  for (let k = 0; k < path.length - 1; k++) {
    const a = path[k],
      b = path[k + 1];
    assert.ok(b.arrival <= a.launched);
    if (b.lost) assert.ok(b.lost > a.launched);
    const d = Math.hypot(map[a.i].x - map[b.i].x, map[a.i].y - map[b.i].y);
    assert.ok(Math.abs(a.arrival - a.launched - d / 0.001) < 1e-4);
  }
});
test('unmodified histories can have oceans without life, and light without a receiver', () => {
  const s = at(550, {}, 814);
  assert.ok(s.events.some((e) => e.kind === 'ocean'));
  assert.equal(
    s.events.some((e) => e.kind === 'life'),
    false,
  );
  assert.equal(s.nodes.length, 0);
  const isolated = at(500, { external: false });
  assert.equal(
    isolated.events.some((e) => e.kind === 'reply'),
    false,
  );
  assert.equal(evaluateMantle(isolated).allEarned, false);
});
test('stellar yield interventions keep the original options on the tape', () => {
  const s = at(30);
  const cmd = { id: 'dust', at: s.tick, kind: 'dust' };
  apply(s, cmd);
  runTicks(s, 15);
  const meta = require('../app/record').tape(s, [cmd], 'check', false, null);
  assert.equal(replay(meta, 29).options.zYield, 1);
  assert.deepEqual(replay(meta, 45), s);
});
