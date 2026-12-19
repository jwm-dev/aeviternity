const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { Script } = require('node:vm');
const { mass, sampleCosmos, terrain, first, createState } = require('../app/kernel');
const { stepSystem, runTicks, summarize, apply, routes, speed } = require('../app/clock');
const { filterRecord } = require('../app/record');
const { server, bundle } = require('../app/server');
const {
  connect,
  ensureBranch,
  snapshot,
  readTape,
  advanceBranch,
  enqueueCommand,
  forkBranch,
  createStudy,
  processOneStudyJob,
  getStudy,
  replay,
} = require('../app/store');
const at = (tick, options = {}, seed = 814) => runTicks(createState(seed, options), tick);
const fork = (s, kind, params, id = 'trial') => {
  const alt = structuredClone(s);
  apply(alt, { kind, params, id });
  return alt;
};
test('cooling, seeded geography and a bounded material account', () => {
  assert.ok(sampleCosmos(380000).Tcmb > 2700);
  assert.ok(sampleCosmos(4e9).Tcmb < sampleCosmos(1e9).Tcmb);
  assert.equal(terrain(814).elevation.length, 96 * 64);
  const s = createState(),
    initial = mass(s);
  for (let i = 0; i < 300; i++) {
    const before = s.year;
    stepSystem(s);
    assert.ok(s.year > before);
    assert.ok(Math.abs(mass(s) - initial) < 1e-7);
  }
  const l = s.ledger;
  assert.equal(
    l.mined,
    l.refined +
      l.lost +
      s.flights.length +
      s.nodes.reduce((x, n) => x + n.ore, 0) +
      s.world.towns.reduce((x, n) => x + n.ore, 0),
  );
  assert.ok(Math.abs(l.work - l.spent - s.nodes.reduce((x, n) => x + n.energy, s.world.power)) < 1e-6);
});
test('no stellar metal yield means no rocky world, settlements or flights across 100 seeds', () => {
  for (let seed = 814; seed < 914; seed++) {
    const s = at(240, { zYield: 0 }, seed);
    assert.equal(summarize(s).rocky, 0);
    assert.equal(s.world, null);
    assert.deepEqual(s.nodes, []);
    assert.deepEqual(s.flights, []);
  }
});
test('unseeded seas remain lifeless, an icebound coast need not follow the reference run', () => {
  const quiet = at(270, { origin: false });
  assert.ok(first(quiet, 'ocean'));
  assert.equal(quiet.world.oxygen, 0);
  assert.ok(!first(quiet, 'air'));
  const cold = at(240, {}, 823);
  assert.ok(first(cold, 'ice'));
  assert.ok(!first(cold, 'orbit'));
});
test('removing producers removes biological oxygen production', () => {
  const s = fork(at(100), 'sterile');
  const oxygen = s.world.oxygen;
  runTicks(s, 90);
  assert.equal(s.world.source, 0);
  assert.ok(s.world.oxygen <= oxygen);
  assert.equal(s.nodes.length, 0);
});
test('a channel closure and corrupted cues reach the same population the viewer inspects', () => {
  const s = at(94),
    closed = fork(s, 'inlet'),
    scramble = fork(s, 'scramble');
  for (const x of [closed, scramble, s]) runTicks(x, 36);
  assert.notEqual(closed.world.mat.length, s.world.mat.length);
  assert.notDeepEqual(scramble.world.mat, s.world.mat);
  assert.ok(s.world.fossils.length > 0);
});
test('impact and lost knowledge have consequences downstream', () => {
  const pre = at(141);
  const hit = runTicks(fork(pre, 'impact'), 160);
  const archive = runTicks(fork(at(146), 'archive'), 150);
  assert.equal(hit.nodes.length, 0);
  assert.equal(archive.world.device, undefined);
  assert.ok(runTicks(pre, 160).nodes.length > 1);
});
test('the archived gauge has ancestors, a working controller and a physical descendant', () => {
  const s = at(185),
    w = s.world;
  assert.ok(w.lastLesson.from !== w.lastLesson.to);
  assert.ok(w.fossils.some((f) => f.root === w.device.calibration));
  assert.ok(w.device.error < w.device.naive && w.device.repairs > 0);
  assert.ok(s.flights.length);
  assert.equal(s.flights[0].calibration, w.device.calibration);
  const f = s.flights[0],
    a = s.clouds[f.from],
    b = s.clouds[f.to];
  assert.ok(Math.abs((f.due - f.depart) * speed - Math.hypot(a.x - b.x, a.y - b.y)) < 1e-5);
  const due = f.due;
  s.nodes[0].alive = false;
  while (s.year < due - 1e-6) stepSystem(s);
  assert.ok(s.events.some((e) => e.parent === f.anchor && e.year >= due - 1e-6));
  assert.ok(!s.flights.includes(f));
});
test('a return message reaches a real receiver, then contributes to a repair', () => {
  const s = at(315);
  assert.ok(first(s, 'land').year < first(s, 'return').year);
  assert.ok(first(s, 'mutual') && first(s, 'care'));
  assert.ok(s.nodes.some((n) => n.service && n.savedError > 0));
  assert.equal(runTicks(fork(at(170), 'silence'), 145).returns, 0);
});
test('a launch fails before construction, then debits source stock and work exactly once', () => {
  assert.equal(fork(at(60), 'relay', { from: 1, to: 2 }).receipts.trial.status, 'rejected');
  const s = runTicks(fork(at(166), 'reserve'), 30),
    home = s.nodes[0];
  const route = routes(s, s.host)[0];
  const a = fork(s, 'relay', { from: s.host, to: route.i }, 'launch');
  assert.equal(a.receipts.launch.status, 'launched');
  assert.equal(home.ore - a.nodes[0].ore, 1);
  assert.equal(home.energy - a.nodes[0].energy, 22);
  runTicks(a, 320);
  assert.ok(['arrived', 'lost'].includes(a.receipts.launch.status));
  assert.equal(a.deliveries.filter((d) => d.to === route.i).length <= 1, true);
});
test('observations never include an emission that has yet to arrive', () => {
  const s = at(285);
  assert.ok(filterRecord(createState()).opaque);
  s.traces = [{ site: 4, sent: s.year - 1, arrival: s.year + 3 }];
  assert.deepEqual(filterRecord(s).signals, []);
  s.year += 4;
  assert.equal(filterRecord(s).signals.length, 1);
  assert.ok(!JSON.stringify(filterRecord(s)).includes('trueAnswer'));
});
test('restarts preserve full state, future gradient, in-flight craft and replay', () => {
  const s = at(200),
    copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(runTicks(s, 155), runTicks(copy, 155));
  const log = [
    { at: 95, kind: 'inlet' },
    { at: 110, kind: 'scramble' },
  ];
  const forked = fork(at(95), 'inlet', undefined, undefined);
  // Use the identical committed input including its receipt ID.
  log[0].id = 'trial';
  runTicks(forked, 15);
  apply(forked, log[1]);
  runTicks(forked, 70);
  assert.deepEqual(replay({ seed: 814, log, tick: 180 }, 180), forked);
});
test('the distributed browser uses the exact same modules', () => {
  const script = bundle().split('<script>')[1].split('</script>')[0];
  new Script(script);
  assert.ok(script.includes('function stepSystem('));
});
test('liveness is independent of Redis and readiness withdraws on failure', async (t) => {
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
const opts = { skip: !process.env.TEST_REDIS_ADDR };
test('Redis fences stale checkpoints, acks, and replay while paused', opts, async (t) => {
  const { db, advance } = await fixture(t);
  const results = await Promise.all([1, 2].map((i) => advanceBranch(db, 'main', 'w' + i)));
  assert.equal(results.filter(Boolean).length, 1);
  await enqueueCommand(db, 'main', { kind: 'fastforward', params: { ticks: 63 } });
  assert.equal(await advance(() => db.set('run:main:lease', 'new owner')), false);
  assert.equal(await db.hlen('run:main:points'), 0);
  await advance();
  assert.equal(await db.hlen('run:main:points'), 1);
  await enqueueCommand(db, 'main', { kind: 'pause', params: { paused: true } });
  await advance();
  const cmd = await enqueueCommand(db, 'main', { kind: 'inlet' });
  await advance();
  assert.equal((await snapshot(db, 'main')).tick, 64);
  assert.ok((await snapshot(db, 'main')).flags.closed);
  assert.equal(JSON.parse(await db.get('receipt:' + cmd.id)).status, 'applied');
  await enqueueCommand(db, 'main', { kind: 'fastforward', params: { ticks: 56 } });
  await advance();
  const before = await readTape(db, 'main');
  const alt = await forkBranch(db, { tick: 97, fromBranch: 'main' });
  assert.deepEqual(await snapshot(db, alt.branch), replay(before, 97));
  assert.deepEqual(await snapshot(db, 'main', 97), replay(before, 97));
  assert.deepEqual(await readTape(db, 'main'), before);
});
test('interrupted study work is reclaimed without a duplicate result', opts, async (t) => {
  const { db } = await fixture(t);
  const job = await createStudy(db, 814, 1, 148);
  await assert.rejects(
    processOneStudyJob(db, 'killed', () => {
      throw Error('crash');
    }),
  );
  const pending = await db.zrange('work', 0, -1);
  assert.equal(pending.length, 3);
  for (const q of pending) await db.zadd('work', 0, q);
  for (let i = 0; i < 3; i++) assert.ok(await processOneStudyJob(db, 'replacement'));
  const m = await getStudy(db, job.id);
  assert.equal(m.done, 3);
  assert.equal(new Set(m.results.map((v) => v.treatment)).size, 3);
  assert.equal(await processOneStudyJob(db, 'done'), false);
});

test('a written record can replace missing teachers, isolation interrupts learning', () => {
  const early = runTicks(fork(at(144), 'teachers'), 120);
  const late = runTicks(fork(at(147), 'teachers'), 120);
  const isolated = runTicks(fork(at(135), 'isolate'), 120);
  assert.equal(early.world.device, undefined);
  assert.ok(late.world.device.repairs > 0);
  const decision = at(162).world.device;
  assert.ok(decision.deferred < 0.44 && decision.serviced > 0.44 && decision.reserve > 0);
  assert.equal(isolated.world.insight, 0);
  assert.equal(isolated.world.towns.length, 0);
});
test('a received policy survives per-step persistence and subsequent training', () => {
  let restored = at(205);
  const continuous = structuredClone(restored);
  for (let i = 0; i < 110; i++) {
    stepSystem(continuous);
    stepSystem(restored);
    restored = JSON.parse(JSON.stringify(restored));
  }
  assert.ok(first(continuous, 'mutual'));
  assert.deepEqual(restored, continuous);
});
test('relayed maintenance has a physical origin and arrival before the repair', () => {
  const s = at(720);
  const renewal = first(s, 'renew');
  assert.ok(renewal);
  const prior = (e) => s.events.find((a) => a.id === e.parent);
  const arrival = prior(renewal),
    relay = prior(arrival),
    repair = prior(relay);
  assert.equal(arrival.kind, 'return');
  assert.equal(relay.kind, 'weave');
  assert.ok(['renew', 'restore'].includes(repair.kind));
  assert.ok(relay.year < arrival.year && arrival.year <= renewal.year);
  assert.ok(!first(runTicks(fork(at(170), 'silence'), 550), 'renew'));
});
test('a worker lost mid-flight cannot publish, its successor replays a fork once', opts, async (t) => {
  const { db, advance } = await fixture(t);
  for (const ticks of [64, 64, 56]) {
    await enqueueCommand(db, 'main', { kind: 'fastforward', params: { ticks } });
    await advance();
  }
  const alt = await forkBranch(db, { fromBranch: 'main', tick: 181 });
  const from = await snapshot(db, alt.branch);
  assert.ok(from.flights.length);
  const order = await enqueueCommand(db, alt.branch, { kind: 'fastforward', params: { ticks: 64 } });
  await assert.rejects(
    advanceBranch(db, alt.branch, 'failed', 100, () => {
      throw Error('process interrupted');
    }),
  );
  assert.equal((await snapshot(db, alt.branch)).tick, 181);
  assert.equal(JSON.parse(await db.get('receipt:' + order.id)).status, 'queued');
  await db.del('run:' + alt.branch + ':lease');
  assert.ok(await advanceBranch(db, alt.branch, 'successor'));
  assert.deepEqual(await snapshot(db, alt.branch), runTicks(from, 64));
  assert.equal(JSON.parse(await db.get('receipt:' + order.id)).status, 'applied');
  assert.equal((await snapshot(db, 'main')).tick, 184);
});
