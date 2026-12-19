// Redis-backed distributed checkpoint store with Lua-fenced leases,
// counterfactual branch forking, immutable receipts, and parallel study queue.
const { randomUUID } = require('node:crypto');
const Redis = require('ioredis');
const {
  DEFAULT_PARAMS,
  createState,
  applyCommand,
  refreshSummary,
  summarize,
  csvHeader,
  csvRow,
} = require('./kernel');
const { stepSystem, runTicks } = require('./clock');
const { createStory, applyStoryCommand, stepStory } = require('./story');
const { filterRecord } = require('./record');

const BRANCHES = ['main', 'fork'];
const VALID_BRANCH = new Set(BRANCHES);
const json = JSON.stringify;

function connect(addr = process.env.REDIS_ADDR || '127.0.0.1:6379', prefix = 'aev2:') {
  const [host, port] = addr.split(':');
  const db = new Redis({
    host,
    port: Number(port),
    password: process.env.REDIS_PASSWORD || undefined,
    keyPrefix: prefix,
    enableOfflineQueue: false,
    commandTimeout: 1800,
    maxRetriesPerRequest: 1,
  });
  db.on('error', () => {});
  return db;
}

// Verify random lease token inside the atomic Redis commit so an expired worker cannot clobber newer state.
const commitLua = `
  if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
  redis.call("MSET", KEYS[2], ARGV[2], KEYS[3], ARGV[3], KEYS[6], ARGV[7])
  if tonumber(ARGV[4]) > 0 then redis.call("LTRIM", KEYS[4], ARGV[4], -1) end
  if ARGV[5] ~= "" then redis.call("SET", KEYS[5], ARGV[5]) end
  redis.call("PSETEX", KEYS[1], ARGV[6], "cooldown")
  return 1
`;

function branchKeys(name) {
  return ['lease', 'state', 'view', 'inbox', 'history', 'tick', 'paused', 'speed', 'ckpts'].map(
    (k) => `run:${name}:${k}`,
  );
}

// Ensure initial t=0 state exists once on boot (starting from nothing!).
async function ensureBranch(db, name = 'main', seed = 814) {
  const keys = branchKeys(name);
  const exists = await db.exists(keys[1]);
  if (exists) return false;
  const s = createState(seed, {}, name);
  s.story = createStory(seed);
  const frame = summarize(s);
  const view = {
    owner: 'seed',
    branch: name,
    state: s,
    frame,
    record: filterRecord(s),
    time: Date.now(),
    paused: false,
    speed: 1,
    stride: 1,
  };
  const set = await db.set(keys[1], json(s), 'NX');
  if (!set) return false;
  await db.mset(
    keys[2], json(view),
    keys[4], json([frame]),
    keys[5], String(s.tick),
    keys[6], '0',
    keys[7], '1',
  );
  await db.hset(keys[8], '0', json(s));
  return true;
}

// Advance a branch by one tick if leased and not paused (or if queued commands/step exist).
async function advanceBranch(db, name, owner, baseIntervalMs = 1500, beforeCommit) {
  if (!VALID_BRANCH.has(name)) return false;
  const keys = branchKeys(name);
  const hasState = await db.exists(keys[1]);
  if (!hasState) {
    if (name === 'main') await ensureBranch(db, 'main', 814);
    else return false;
  }

  const [pausedRaw, speedRaw, mailLen] = await Promise.all([
    db.get(keys[6]),
    db.get(keys[7]),
    db.llen(keys[3]),
  ]);
  const paused = pausedRaw === '1';
  const speed = Math.max(1, Math.min(16, Number(speedRaw) || 1));

  if (paused && mailLen === 0) return false;

  const id = randomUUID();
  const claimed = await db.eval(
    `return redis.call("SET", KEYS[1], ARGV[1], "PX", 10000, "NX")`,
    1,
    keys[0],
    id,
  );
  if (!claimed) return false;

  const [rawState, mailRaw, rawHist] = await Promise.all([
    db.get(keys[1]),
    db.lrange(keys[3], 0, 15),
    db.get(keys[4]),
  ]);
  if (!rawState) return false;

  const state = JSON.parse(rawState);
  const mail = mailRaw.map((m) => JSON.parse(m));
  let shouldStep = !paused;
  const commands = [];
  const receiptUpdates = [];
  let nextPaused = paused;
  let nextSpeed = speed;

  for (const msg of mail) {
    if (msg.kind === 'pause') {
      nextPaused = Boolean(msg.params?.paused);
      shouldStep = false;
      continue;
    }
    if (msg.kind === 'speed') {
      nextSpeed = Math.max(1, Math.min(16, Number(msg.params?.speed) || 1));
      continue;
    }
    if (msg.kind === 'step') {
      shouldStep = true;
      continue;
    }
    if (msg.kind === 'fastforward') {
      const n = Math.max(1, Math.min(90, Number(msg.params?.ticks) || 40));
      const before = state.tick;
      const hist = rawHist ? JSON.parse(rawHist) : [];
      for (let i = 0; i < n; i++) {
        const f = stepSystem(state);
        hist.push(f);
        if (state.tick % 4 === 0) await db.hset(keys[8], String(state.tick), json(state));
      }
      const trimmed = hist.slice(-480);
      if (msg.receiptId) receiptUpdates.push({ id: msg.receiptId, status: 'applied', fromTick: before, toTick: state.tick });
      const view = {
        owner,
        branch: name,
        state,
        frame: summarize(state),
        record: filterRecord(state),
        time: Date.now(),
        paused: nextPaused,
        speed: nextSpeed,
        stride: 1,
      };
      if (beforeCommit) await beforeCommit();
      const ok = await db.eval(
        commitLua,
        6,
        keys[0], keys[1], keys[2], keys[3], keys[4], keys[5],
        id, json(state), json(view), mailRaw.length, json(trimmed), 250, state.tick,
      );
      if (ok) {
        await db.mset(keys[6], nextPaused ? '1' : '0', keys[7], String(nextSpeed));
        for (const r of receiptUpdates) await db.set(`receipt:${r.id}`, json(r));
      }
      return Boolean(ok);
    }
    commands.push(msg);
    if (msg.receiptId) {
      receiptUpdates.push({
        id: msg.receiptId,
        status: 'applied',
        tick: state.tick,
        kind: msg.kind,
        params: msg.params ?? null,
        target: msg.target ?? null,
      });
    }
  }

  let hist = rawHist ? JSON.parse(rawHist) : [summarize(state)];
  let frame;
  if (shouldStep) {
    frame = stepSystem(state, commands);
    hist.push(frame);
    if (hist.length > 480) hist = hist.slice(-480);
  } else {
    for (const cmd of commands) applyCommand(state, cmd);
    refreshSummary(state);
    frame = summarize(state);
  }

  if (state.tick % 4 === 0 || commands.length > 0) {
    await db.hset(keys[8], String(state.tick), json(state));
    const ckptFields = await db.hkeys(keys[8]);
    if (ckptFields.length > 64) {
      const sorted = ckptFields.map(Number).sort((a, b) => a - b);
      const drop = sorted.slice(0, sorted.length - 64).map(String);
      if (drop.length) await db.hdel(keys[8], ...drop);
    }
  }

  const interval = Math.max(120, Math.round(baseIntervalMs / nextSpeed));
  const view = {
    owner,
    branch: name,
    state,
    frame,
    record: filterRecord(state),
    time: Date.now(),
    paused: nextPaused,
    speed: nextSpeed,
    stride: 1,
  };

  if (beforeCommit) await beforeCommit();
  const ok = await db.eval(
    commitLua,
    6,
    keys[0], keys[1], keys[2], keys[3], keys[4], keys[5],
    id, json(state), json(view), mailRaw.length, json(hist), interval, state.tick,
  );
  if (ok) {
    await db.mset(keys[6], nextPaused ? '1' : '0', keys[7], String(nextSpeed));
    for (const r of receiptUpdates) {
      await db.set(`receipt:${r.id}`, json({ ...r, appliedAtTick: state.tick }));
    }
    if (state.tick % 20 === 0 || commands.length > 0) {
      console.log(name, 'tick', state.tick, 'regime', state.regime, 'tier', frame.maxTier, 'cmds', commands.length);
    }
  }
  return Boolean(ok);
}

async function enqueueCommand(db, branch, payload) {
  if (!VALID_BRANCH.has(branch)) return { error: 'Unknown branch', status: 400 };
  const receiptId = randomUUID().slice(0, 12);
  const cmd = {
    receiptId,
    kind: String(payload.kind || ''),
    target: Number.isInteger(payload.target) ? payload.target : undefined,
    params: payload.params && typeof payload.params === 'object' ? payload.params : undefined,
    queuedAt: Date.now(),
  };
  const allowed = new Set([
    'perturb', 'barrier', 'scramble', 'focus', 'edge', 'relay', 'unlock', 'pause', 'speed', 'step', 'fastforward',
    'ripples', 'supernova', 'comet', 'nudge_orbit', 'vent_heat', 'volcano', 'slow_o2', 'asteroid', 'solar', 'burn_coal', 'broadcast',
  ]);
  if (!allowed.has(cmd.kind)) return { error: 'Unsupported command kind', status: 400 };

  const keys = branchKeys(branch);
  if (cmd.kind === 'pause') {
    await db.set(keys[6], cmd.params?.paused ? '1' : '0');
  }
  if (cmd.kind === 'speed') {
    await db.set(keys[7], String(Math.max(1, Math.min(16, Number(cmd.params?.speed) || 1))));
  }
  const len = await db.rpush(keys[3], json(cmd));
  const receipt = {
    id: receiptId,
    branch,
    status: 'queued',
    kind: cmd.kind,
    target: cmd.target ?? null,
    params: cmd.params ?? null,
    queueDepth: len,
    queuedAt: cmd.queuedAt,
  };
  await db.set(`receipt:${receiptId}`, json(receipt));
  return { receipt };
}

async function forkBranch(db, { fromBranch = 'main', tick = null, kind = null, params = null, seed = null, rewind = false } = {}) {
  if (!VALID_BRANCH.has(fromBranch)) return { error: 'Unknown source branch', status: 400 };
  const srcKeys = branchKeys(fromBranch);
  let raw = null;
  if (Number.isInteger(tick)) {
    raw = await db.hget(srcKeys[8], String(tick));
    if (!raw && rewind) {
      const keys = (await db.hkeys(srcKeys[8])).map(Number).filter((n) => Number.isInteger(n) && n <= tick).sort((a, b) => a - b);
      if (keys.length) raw = await db.hget(srcKeys[8], String(keys[keys.length - 1]));
    }
  }
  const currentRaw = await db.get(srcKeys[1]);
  if (!raw) raw = currentRaw;
  if (!raw) return { error: 'Source branch not initialized', status: 404 };

  const srcState = JSON.parse(currentRaw || raw);
  let state = JSON.parse(raw);
  if (!state.story) state.story = createStory(state.seed);
  if (rewind && Number.isInteger(tick) && tick >= 0 && state.tick > tick) {
    const replay = createState(srcState.seed, srcState.params, 'fork');
    replay.story = createStory(srcState.seed);
    if (tick > 0) runTicks(replay, Math.min(200, tick));
    state = replay;
  }
  const forkState = seed
    ? { ...createState(seed, state.params, 'fork'), story: createStory(seed) }
    : { ...state, branch: 'fork', parent: { branch: fromBranch, tick: state.tick, kind } };
  if (kind) {
    const handled = applyStoryCommand(forkState, { kind, params });
    if (!handled) applyCommand(forkState, { kind, params });
    stepStory(forkState);
    refreshSummary(forkState);
  }
  const frame = summarize(forkState);
  const fk = branchKeys('fork');
  const view = {
    owner: 'fork',
    branch: 'fork',
    state: forkState,
    frame,
    record: filterRecord(forkState),
    time: Date.now(),
    paused: false,
    speed: 1,
    stride: 1,
  };
  await db.mset(
    fk[1], json(forkState),
    fk[2], json(view),
    fk[4], json([frame]),
    fk[5], String(forkState.tick),
    fk[6], '0',
    fk[7], '1',
  );
  await db.del(fk[3], fk[0], fk[8]);
  await db.hset(fk[8], String(forkState.tick), json(forkState));
  const id = randomUUID().slice(0, 12);
  const receipt = { id, branch: 'fork', status: 'forked', fromBranch, fromTick: state.tick, kind, params };
  await db.set(`receipt:${id}`, json(receipt));
  return { receipt, frame };
}

async function resetMain(db, seed = 814) {
  const mk = branchKeys('main');
  const fk = branchKeys('fork');
  await db.del(...mk, ...fk);
  await ensureBranch(db, 'main', seed);
  const receiptId = randomUUID().slice(0, 12);
  const receipt = { id: receiptId, branch: 'main', status: 'reset', seed, tick: 0 };
  await db.set(`receipt:${receiptId}`, json(receipt));
  return { receipt };
}

const STUDY_TREATMENTS = [
  { name: 'control', kind: null, params: null },
  { name: 'pass_severed', kind: 'barrier', params: { open: false } },
  { name: 'cues_scrambled', kind: 'scramble', params: { scrambled: true } },
];

async function createStudy(db, seedStart = 814, count = 12, ticks = 75) {
  const studyId = randomUUID().slice(0, 10);
  const n = Math.max(3, Math.min(24, Number(count) || 12));
  const t = Math.max(40, Math.min(95, Number(ticks) || 75));
  const total = n * STUDY_TREATMENTS.length;
  await db.hset(`study:${studyId}:meta`, {
    id: studyId,
    seedStart: String(seedStart),
    count: String(n),
    ticks: String(t),
    total: String(total),
    done: '0',
    createdAt: String(Date.now()),
  });
  const jobs = [];
  for (let i = 0; i < n; i++) {
    for (const tr of STUDY_TREATMENTS) {
      jobs.push(json({ studyId, seed: seedStart + i, treatment: tr.name, kind: tr.kind, params: tr.params, ticks: t }));
    }
  }
  await db.rpush('study:queue', ...jobs);
  return { id: studyId, total, count: n, ticks: t };
}

async function processOneStudyJob(db, workerId) {
  const raw = await db.lpop('study:queue');
  if (!raw) return false;
  const job = JSON.parse(raw);
  const s = createState(job.seed, {}, job.treatment);
  runTicks(s, Math.min(55, job.ticks));
  if (job.kind) applyCommand(s, { kind: job.kind, params: job.params });
  const rem = Math.max(0, job.ticks - 55);
  if (rem > 0) runTicks(s, rem);
  const f = summarize(s);
  const result = {
    seed: job.seed,
    treatment: job.treatment,
    worker: workerId,
    occupiedWells: f.occupiedWells,
    activeWells: f.activeWells,
    maxTier: f.maxTier,
    knowledge: f.knowledge,
    semInfo: f.semInfo,
    Neff: f.Neff,
    coopFrac: f.coopFrac,
    csv: csvRow(s, f),
  };
  await db.hset(`study:${job.studyId}:results`, `${job.seed}:${job.treatment}`, json(result));
  await db.hincrby(`study:${job.studyId}:meta`, 'done', 1);
  return true;
}

async function getStudy(db, studyId) {
  const meta = await db.hgetall(`study:${studyId}:meta`);
  if (!meta || !meta.id) return null;
  const rawResults = await db.hvals(`study:${studyId}:results`);
  const results = rawResults.map((x) => JSON.parse(x));
  return {
    id: meta.id,
    seedStart: Number(meta.seedStart),
    count: Number(meta.count),
    ticks: Number(meta.ticks),
    total: Number(meta.total),
    done: results.length,
    results,
    header: csvHeader(),
  };
}

function buildCsv(state, histFrames = []) {
  const rows = [csvHeader()];
  if (histFrames.length) {
    for (const f of histFrames) rows.push(csvRow(state, f));
  } else {
    rows.push(csvRow(state));
  }
  return rows.join('\n');
}

module.exports = {
  BRANCHES,
  DEFAULT_PARAMS,
  connect,
  branchKeys,
  ensureBranch,
  advanceBranch,
  enqueueCommand,
  forkBranch,
  resetMain,
  createStudy,
  processOneStudyJob,
  getStudy,
  buildCsv,
};
