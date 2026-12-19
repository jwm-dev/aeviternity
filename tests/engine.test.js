const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { createGarden, NOW, cosmos, Eflight, pool, surveys } = require('../app/model');
const { connect, advanceWorld, enqueue } = require('../app/store');
const { server } = require('../app/server');
test('expansion cools toward the measured background temperature', () => {
  assert.ok(NOW > 13.7e9 && NOW < 13.9e9);
  assert.ok(cosmos(380000).T > 2800);
  assert.equal(cosmos(NOW).T, 2.7255);
});
test('local models propagate cells and update the learner only after its first prediction', () => {
  assert.equal(pool[0].pop, 6);
  assert.ok(pool.at(-1).pop > 6);
  assert.equal(surveys[0].prob, 0.5);
  assert.notEqual(surveys.at(-1).prob, 0.5);
});
test('a JSON restart preserves flight schedules, inheritance and stochastic history', () => {
  const a = createGarden(814);
  for (let i = 0; i < 120; i++) a.step();
  assert.ok(a.frame().flights.length);
  const b = createGarden(814, JSON.parse(JSON.stringify(a.save())));
  for (let i = 0; i < 480; i++) {
    a.step();
    b.step();
  }
  assert.deepEqual(a.save(), b.save());
});
test('a command respects light delay, energy and finite transit time', () => {
  const a = createGarden(814),
    order = { from: 0, to: a.nodes[0].links[1].i, due: 2, id: 'one' };
  a.step([order]);
  assert.equal(order.result, undefined);
  a.step([order]);
  assert.equal(order.result, 'Low reserve');
  const snap = a.save();
  snap.habitats[0].reserve = Eflight + 1;
  const b = createGarden(814, snap);
  order.result = null;
  b.step([order]);
  assert.equal(order.result, 'Launched');
  assert.ok(b.frame().states[0].reserve < Eflight);
  assert.ok(order.eta > 3);
  assert.equal(b.frame().states.length, 1);
});
test('liveness survives a dependency outage while readiness fails', async (t) => {
  const s = server(
    {
      ping: async () => {
        throw Error('offline');
      },
    },
    'worker',
  ).listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(() => s.close());
  const get = (path) => fetch('http://127.0.0.1:' + s.address().port + path);
  assert.equal((await get('/healthz')).status, 200);
  assert.equal((await get('/ready')).status, 503);
});
test(
  'Redis excludes competing leases, fences a stale writer and retains an order',
  { skip: !process.env.TEST_REDIS_ADDR },
  async (t) => {
    const db = connect(process.env.TEST_REDIS_ADDR, randomUUID() + ':');
    await once(db, 'ready');
    t.after(() => db.disconnect());
    const attempt = (cb) => advanceWorld(db, 'living', 'test', 1000, cb);
    const results = await Promise.all([attempt(), attempt()]);
    assert.equal(results.filter(Boolean).length, 1);
    await db.del('living:lease');
    assert.equal(await attempt(), false);
    assert.equal(await advanceWorld(db, 'control', 'other'), true);
    assert.equal(await enqueue(db, 0, 0), null);
    const order = await enqueue(db, 0, createGarden(814).nodes[0].links[0].i);
    assert.ok(order.id);
    await db.del('living:lease');
    assert.equal(await attempt(() => db.set('living:lease', 'replacement')), false);
    assert.equal(await db.llen('living:inbox'), 1);
    await db.del('living:lease');
    assert.equal(await attempt(), true);
    assert.equal(JSON.parse(await db.get('living:view')).frame.k, 1121);
    assert.equal(await db.llen('living:inbox'), 0);
    assert.equal(JSON.parse(await db.get('dispatch:' + order.id)).from, 0);
  },
);

test('browser bundle parses as one program and exposes the observatory', () => {
  const html = require('../app/server').bundle();
  assert.match(html, /id="universe"/);
  new (require('node:vm').Script)(html.match(/<script>([\s\S]*)<\/script>/)[1]);
});
test('a requested carrier spends energy, travels and changes the paired state', () => {
  const base = createGarden(814);
  for (let k = 0; k < 1120; k++) base.step();
  const experiment = createGarden(814, JSON.parse(JSON.stringify(base.save())));
  const request = { from: 63, to: 46, due: 1122, id: 'manual' };
  for (let k = 0; k < 2; k++) {
    experiment.step([request]);
    base.step();
  }
  assert.equal(request.result, 'Launched');
  const reserve = (run) => run.frame().states.find((h) => h.i === 63).reserve;
  assert.ok(reserve(base) - reserve(experiment) > 5600);
  assert.equal(
    base.frame().flights.some((f) => f.request === 'manual'),
    false,
  );
  while (experiment.frame().k < request.eta) experiment.step([request]);
  assert.ok(['Founded', 'Landing failed', 'Resupplied'].includes(request.result));
});
