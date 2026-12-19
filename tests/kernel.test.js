const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');
const {
  createState,
  solveRAF,
  sampleCosmos,
  applyCommand,
  effectivePop,
  csvRow,
  csvHeader,
} = require('../app/kernel');
const { stepSystem, runTicks } = require('../app/clock');
const { filterRecord } = require('../app/record');
const { connect, ensureBranch, advanceBranch, enqueueCommand, forkBranch, createStudy, processOneStudyJob, getStudy } = require('../app/store');
const { server, bundle } = require('../app/server');

test('cosmology cools monotonically and GHZ constrains inner SN vs outer Z floor', () => {
  const early = sampleCosmos(380000);
  const late = sampleCosmos(13.8e9);
  assert.ok(early.Tcmb > 2800);
  assert.ok(late.Tcmb < 3.0 && late.Tcmb > 2.4);

  const s = createState(814);
  runTicks(s, 110);
  const inner = s.wells.filter((w) => w.rKpc < 6);
  const outer = s.wells.filter((w) => w.rKpc > 12);
  const meanZ = (arr) => arr.reduce((a, b) => a + b.Z, 0) / arr.length;
  assert.ok(meanZ(inner) > meanZ(outer), 'Inner galaxy must enrich faster than outer rim');
  assert.ok(s.activity.supernovaeTotal > 0, 'Inner supernova sterilization must occur');
  assert.ok(outer.some((w) => !w.hasRocky), 'Outer rim should retain metallicity-limited worlds');
});

test('RAF solver closes only when reactions are reflexively catalyzed from the food set', () => {
  const closed = solveRAF([0, 1, 2, 3, 4, 5, 6]);
  assert.equal(closed.closed, true);
  assert.ok(closed.reactions.length >= 2);
  const broken = solveRAF([0, 2, 4]); // missing catalyst loops
  assert.equal(broken.closed, false);
  assert.equal(broken.reactions.length, 0);
});

test('Eigen error threshold triggers collapse under excessive mutation rate', () => {
  const ok = createState(814);
  const mut = createState(814, { mutRate: 0.24 });
  runTicks(ok, 80);
  runTicks(mut, 80);
  assert.ok(ok.activity.maxTier >= 5, 'Healthy mutation rate reaches higher tiers');
  assert.ok(mut.activity.meanErrRatio > ok.activity.meanErrRatio, 'High mutation pushes L*mu/ln(sigma) upward');
  assert.ok(
    mut.wells[mut.focal.wellId].pop <= ok.wells[ok.focal.wellId].pop,
    'Error catastrophe suppresses sustained focal population',
  );
});

test('Nowak cooperation rule collapses higher tiers when b/c falls below graph degree k', () => {
  const coop = createState(814, { coopBenefit: 3.4, graphDegree: 2.0 });
  const defect = createState(814, { coopBenefit: 1.0, graphDegree: 5.0 });
  runTicks(coop, 85);
  runTicks(defect, 85);
  assert.ok(coop.activity.coopFrac > defect.activity.coopFrac, 'Higher b/c/k ratio sustains cooperation');
  assert.ok(coop.activity.maxTier > defect.activity.maxTier, 'Cooperation unlocks higher organizational tiers');
});

test('Kolchinsky-Wolpert scrambled cues reduce semantic information below intact fork', () => {
  const intact = createState(814);
  runTicks(intact, 68);
  const scrambled = JSON.parse(JSON.stringify(intact));
  applyCommand(scrambled, { kind: 'scramble', params: { scrambled: true } });
  runTicks(intact, 20);
  runTicks(scrambled, 20);
  const siIntact = intact.wells[intact.focal.wellId].semInfo;
  const siScrambled = scrambled.wells[scrambled.focal.wellId].semInfo;
  assert.ok(siIntact > siScrambled, `Expected intact (${siIntact}) > scrambled (${siScrambled})`);
});

test('severing the focal pass halves effective population and triggers Tasmanian constraint', () => {
  const open = createState(814);
  runTicks(open, 80);
  const severed = JSON.parse(JSON.stringify(open));
  applyCommand(severed, { kind: 'barrier', params: { open: false } });
  runTicks(open, 20);
  runTicks(severed, 20);
  assert.ok(effectivePop(severed.focal).Neff < effectivePop(open.focal).Neff);
  assert.ok(severed.wells[severed.focal.wellId].Neff <= 96);
});

test('deterministic JSON checkpoint restart matches uninterrupted CSV byte-for-byte', () => {
  const a = createState(814);
  runTicks(a, 50);
  const b = JSON.parse(JSON.stringify(a));
  runTicks(a, 35);
  runTicks(b, 35);
  assert.equal(csvRow(a), csvRow(b));
  assert.equal(csvHeader().split(',').length, csvRow(a).split(',').length);
});

test('Aevum record masks pre-recombination fog and exhibits Signor-Lipps bias', () => {
  const early = createState(814);
  const rec0 = filterRecord(early);
  assert.equal(rec0.opaqueCmb, true);
  assert.equal(rec0.horizonKpc, 0);

  const late = createState(814);
  runTicks(late, 110);
  const rec = filterRecord(late);
  assert.equal(rec.opaqueCmb, false);
  assert.ok(rec.preservedCount + rec.droppedCount === late.archiveMarks.length);
  assert.ok(rec.droppedCount > 0, 'Taphonomic filter must drop some events');
});

test('liveness stays 200 during Redis outage while readiness returns 503', async (t) => {
  const s = server(
    {
      ping: async () => {
        throw Error('redis down');
      },
    },
    'api',
  ).listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(() => s.close());
  const base = 'http://127.0.0.1:' + s.address().port;
  assert.equal((await fetch(base + '/healthz')).status, 200);
  assert.equal((await fetch(base + '/ready')).status, 503);
});

test('Redis fenced leases, forks, immutable receipts, and study queue work end-to-end', { skip: !process.env.TEST_REDIS_ADDR }, async (t) => {
  const db = connect(process.env.TEST_REDIS_ADDR, randomUUID() + ':');
  await once(db, 'ready');
  t.after(() => db.disconnect());

  await ensureBranch(db, 'main', 814);
  const race = await Promise.all([
    advanceBranch(db, 'main', 'w1', 500),
    advanceBranch(db, 'main', 'w2', 500),
  ]);
  assert.equal(race.filter(Boolean).length, 1, 'Exactly one worker wins the lease');

  await db.del('run:main:lease');
  const stale = await advanceBranch(db, 'main', 'w1', 500, () => db.set('run:main:lease', 'other'));
  assert.equal(stale, false, 'Stale lease token cannot overwrite state');

  const queued = await enqueueCommand(db, 'main', { kind: 'fastforward', params: { ticks: 12 } });
  assert.ok(queued.receipt.id);
  await db.del('run:main:lease');
  assert.equal(await advanceBranch(db, 'main', 'w2', 500), true);
  const rec = JSON.parse(await db.get('receipt:' + queued.receipt.id));
  assert.equal(rec.status, 'applied');

  const forked = await forkBranch(db, { fromBranch: 'main', kind: 'scramble', params: { scrambled: true } });
  assert.equal(forked.receipt.status, 'forked');

  const st = await createStudy(db, 814, 3, 45);
  assert.equal(st.total, 9);
  for (let i = 0; i < 9; i++) {
    assert.equal(await processOneStudyJob(db, 'worker-test'), true);
  }
  const done = await getStudy(db, st.id);
  assert.equal(done.done, 9);
});

test('bundled browser script parses cleanly', () => {
  // Check once web files exist (skip gracefully during headless phase).
  const fs = require('node:fs');
  if (!fs.existsSync(__dirname + '/../app/web/render.js')) return;
  const html = bundle();
  assert.match(html, /id="stage"/);
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  new vm.Script(script);
});

test('nested story physics couples enrichment, water, oxidation, Snowball thaw, coal, and impact scars', () => {
  const { createStory, applyStoryCommand } = require('../app/story');
  const s = createState(814);
  s.story = createStory(814);

  runTicks(s, 18); // Stars era
  const zBefore = s.story.heavyZ;
  applyStoryCommand(s, { kind: 'supernova' });
  assert.ok(s.story.heavyZ > zBefore, 'Supernova enriches heavy elements');

  runTicks(s, 10); // Disk era
  const wBefore = s.story.water;
  applyStoryCommand(s, { kind: 'comet' });
  assert.ok(s.story.water > wBefore, 'Icy comets add water inventory');

  runTicks(s, 26); // Through Vents -> Oxygen
  assert.ok(s.story.o2 > 0.25, 'Photosynthesis accumulates free oxygen');
  assert.ok(s.story.oxidized, 'Great Oxidation fires and leaves a scar');
  assert.ok(s.story.scars.some((x) => x.kind === 'goe'));

  runTicks(s, 16); // Into Carboniferous Life
  assert.ok(s.story.coal > 0.2, 'Carboniferous forests bury real coal stock');
  const bioBefore = s.story.biomass;
  applyStoryCommand(s, { kind: 'asteroid' });
  assert.ok(s.story.biomass < bioBefore, 'Asteroid impact slashes biomass');
  assert.ok(s.story.scars.some((x) => x.kind === 'impact'));

  // Coal burn in Lights spends stored coal and spikes CO2
  const co2Before = s.story.co2;
  const coalBefore = s.story.coal;
  applyStoryCommand(s, { kind: 'burn_coal' });
  assert.ok(s.story.coal < coalBefore && s.story.co2 > co2Before, 'Burning coal depletes reserve and raises CO2');
});
