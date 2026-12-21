// Redis persistence and lease-fenced worker coordinator for Aeviternity 5.
// Uses key prefix 'aev5:' so prior 'aev4:' data and credentials stay completely intact.
const { randomUUID } = require('node:crypto');
const Redis = require('ioredis');
const { deflateRawSync, inflateRawSync } = require('node:zlib');
const { createState, stepSystem, summarize, runTicks, actions, apply, tape } = require('./sim');

const json = JSON.stringify;
const pack = (s) => deflateRawSync(json(s), { level: 1 }).toString('base64');
const unpack = (x) => JSON.parse(inflateRawSync(Buffer.from(x, 'base64')));
const valid = (name) => typeof name === 'string' && /^(main|[a-f0-9]{12})$/.test(name);
const uid = () => randomUUID().replaceAll('-', '').slice(0, 12);

function connect(addr = process.env.REDIS_ADDR || '127.0.0.1:6379', prefix = 'aev5:') {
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

const namespace = (name) => 'run:' + name + ':';
const keys = (name) => ['state', 'tape', 'queue', 'lease', 'points'].map((f) => namespace(name) + f);

async function install(db, name, s, log, parent = null) {
  const [a, b] = keys(name);
  const encoded = pack(s);
  return db.eval(
    `
  if redis.call('exists',KEYS[1])==1 then return 0 end
  redis.call('mset',KEYS[1],ARGV[1],KEYS[2],ARGV[2])
  redis.call('zadd',KEYS[3],0,ARGV[3])
  return 1`,
    3,
    a,
    b,
    'runs',
    encoded,
    json(tape(s, log, 'seed', false, parent)),
    name,
  );
}

async function ensureBranch(db, name = 'main', seed = 816, options = {}) {
  if (!valid(name)) throw Error('Unknown run');
  if (!(await db.exists(keys(name)[0]))) await install(db, name, createState(seed, options), []);
}

async function readTape(db, name) {
  if (!valid(name)) return null;
  const raw = await db.get(keys(name)[1]);
  return raw ? JSON.parse(raw) : null;
}

function replay(meta, target, base) {
  if (!Number.isInteger(target) || target < 0 || target > meta.tick) throw Error('Outside run');
  const s = base || createState(meta.seed, meta.options || {});
  const input = meta.log.filter((c) => c.at >= s.tick && c.at <= target);
  for (const c of input) {
    runTicks(s, c.at - s.tick);
    apply(s, c);
  }
  runTicks(s, target - s.tick);
  return s;
}

async function snapshot(db, name, tick) {
  if (!valid(name)) return null;
  const [a, b, , , points] = keys(name);
  const [state, meta] = await db.mget(a, b);
  if (!state || !meta) return null;
  const source = JSON.parse(meta);
  if (tick === undefined || tick === source.tick) return unpack(state);
  if (tick < 0 || tick > source.tick || !Number.isInteger(tick)) return null;
  const point = (await db.hkeys(points))
    .map(Number)
    .filter((v) => v <= tick)
    .sort((x, y) => y - x)[0];
  const raw = point !== undefined && (await db.hget(points, String(point)));
  if (!raw) return replay(source, tick);
  const { world, count } = unpack(raw);
  return replay({ ...source, log: source.log.slice(count) }, tick, world);
}

async function forkBranch(db, { fromBranch = 'main', tick, kind, params, seed, options } = {}) {
  const source = await readTape(db, fromBranch);
  const fresh = Number.isSafeInteger(seed);
  if (!fresh && !source) return null;
  const at = fresh ? 0 : (tick ?? source.tick);
  if (!fresh && (!Number.isInteger(at) || at < 0 || at > source.tick || (kind && !actions.includes(kind)))) {
    return null;
  }
  const name = uid();
  const s = fresh ? createState(seed, options || {}) : replay(source, at);
  const log = fresh ? [] : source.log.filter((c) => c.at <= at);
  const parent = fresh ? null : { name: fromBranch, tick: at };
  if (kind) {
    const c = { at: s.tick, kind, params: params || {}, id: uid(), origin: name };
    log.push(c);
    apply(s, c);
    if (s.receipts[c.id]?.status === 'rejected') return null;
  }
  await install(db, name, s, log, parent);
  return { branch: name, parent, tick: s.tick };
}

async function enqueueCommand(db, name, cmd) {
  if (!valid(name) || ![...actions, 'pause', 'step', 'fastforward'].includes(cmd.kind)) return null;
  const [a, , queue] = keys(name);
  const id = uid();
  const order = { id, kind: cmd.kind, params: cmd.params || {} };
  const ok = await db.eval(
    `
  if redis.call('exists',KEYS[1])==0 or redis.call('llen',KEYS[2])>=64 then return 0 end
  redis.call('rpush',KEYS[2],ARGV[1])
  redis.call('set',KEYS[3],ARGV[2])
  redis.call('zadd',KEYS[4],0,ARGV[3])
  return 1`,
    4,
    a,
    queue,
    'receipt:' + id,
    'runs',
    json(order),
    json({ id, status: 'queued', branch: name }),
    name,
  );
  return ok ? { id, status: 'queued', branch: name } : null;
}

const commit = `
if redis.call('get',KEYS[4])~=ARGV[1] then return 0 end
redis.call('mset',KEYS[1],ARGV[2],KEYS[2],ARGV[3])
redis.call('ltrim',KEYS[3],ARGV[4],-1)
if ARGV[5]~='' then
 redis.call('hset',KEYS[5],ARGV[6],ARGV[5])
 if redis.call('hlen',KEYS[5])>5 then
  local oldest=tonumber(ARGV[6])
  for _,v in ipairs(redis.call('hkeys',KEYS[5])) do oldest=math.min(oldest,tonumber(v)) end
  redis.call('hdel',KEYS[5],tostring(oldest))
 end
end
for i=6,#KEYS do redis.call('set',KEYS[i],ARGV[i+2]) end
redis.call('psetex',KEYS[4],ARGV[7],'rest')
return 1`;

async function advanceBranch(db, name, owner, ms = 1200, beforeCommit) {
  const k = keys(name);
  const token = uid();
  if (!(await db.set(k[3], token, 'PX', 12000, 'NX'))) return false;
  const [[raw, t], messages] = await Promise.all([db.mget(k[0], k[1]), db.lrange(k[2], 0, 15)]);
  if (!raw || !t) return false;
  const meta = JSON.parse(t);
  const s = unpack(raw);
  const changed = [];
  const old = json(s.receipts);
  if ((meta.paused || s.ended) && !messages.length) {
    await db.eval(
      `if redis.call('get',KEYS[1])==ARGV[1] then
   if redis.call('llen',KEYS[2])==0 then redis.call('zadd',KEYS[3],ARGV[2],ARGV[3]) end
   redis.call('del',KEYS[1]) end`,
      3,
      k[3],
      k[2],
      'runs',
      token,
      Date.now() + 15000,
      name,
    );
    return false;
  }
  let advance = !meta.paused;
  for (const msg of messages.map((x) => JSON.parse(x))) {
    const p = msg.params;
    if (msg.kind === 'pause') {
      meta.paused = Boolean(p.paused);
      advance = false;
    } else if (msg.kind === 'step' || msg.kind === 'fastforward') {
      const ticks = msg.kind === 'step' ? 1 : Math.min(64, Math.max(1, Math.floor(+p.ticks || 1)));
      runTicks(s, ticks);
      advance = false;
    } else if (!s.ended) {
      const cmd = { ...msg, at: s.tick, origin: name };
      meta.log.push(cmd);
      apply(s, cmd);
    }
    if (!s.receipts[msg.id]) {
      k.push('receipt:' + msg.id);
      changed.push(
        json({
          id: msg.id,
          branch: name,
          tick: s.tick,
          status: s.ended ? 'closed' : 'applied',
          year: s.year,
        }),
      );
    }
  }
  if (advance) stepSystem(s);
  const prior = JSON.parse(old);
  for (const [id, r] of Object.entries(s.receipts)) {
    if (json(prior[id]) !== json(r) && !meta.log.some((c) => c.id === id && c.origin && c.origin !== name)) {
      k.push('receipt:' + id);
      changed.push(json({ ...r, id, branch: name }));
    }
  }
  const checkpoint = s.tick % 64 === 0 ? pack({ world: s, count: meta.log.length }) : '';
  const next = tape(s, meta.log, owner, meta.paused, meta.parent);
  if (beforeCommit) await beforeCommit();
  const ok = await db.eval(
    commit,
    k.length,
    ...k,
    token,
    pack(s),
    json(next),
    messages.length,
    checkpoint,
    s.tick,
    ms,
    ...changed,
  );
  return Boolean(ok);
}

// Paired study queue (retains sterile, lifeless, uneventful seeds and physical age comparisons).
async function createStudy(db, seed = 816, count = 6, ticks = 260) {
  const id = uid();
  const jobs = [];
  const treatments = ['control', 'clear_sightline', 'lose_decoder', 'centralized'];
  for (let i = 0; i < Math.min(50, Math.max(1, count | 0)); i++) {
    for (const treatment of treatments) {
      jobs.push(json({ id, seed: seed + i, treatment, ticks: Math.min(600, Math.max(100, ticks | 0)) }));
    }
  }
  await db
    .multi()
    .set('study:' + id, json({ id, total: jobs.length, treatments }))
    .zadd('work', ...jobs.flatMap((job) => [0, job]))
    .exec();
  return { id, total: jobs.length };
}

async function processOneStudyJob(db, owner, beforeCommit) {
  const now = Date.now();
  const deadline = now + 15000;
  const job = await db.eval(
    `
 local jobs=redis.call('zrangebyscore',KEYS[1],'-inf',ARGV[1],'LIMIT',0,1)
 if #jobs==0 then return nil end
 redis.call('zadd',KEYS[1],ARGV[2],jobs[1])
 return jobs[1]`,
    1,
    'work',
    now,
    deadline,
  );
  if (!job) return false;
  const { id, seed, treatment, ticks } = JSON.parse(job);
  const s = createState(seed, treatment === 'centralized' ? { centralized: true } : {});
  let applied = treatment === 'centralized';
  while (s.tick < ticks && !s.ended) {
    if (
      !applied &&
      treatment === 'clear_sightline' &&
      Object.values(s.worlds).some((w) => w.animals.length)
    ) {
      apply(s, { kind: 'clear_sightline' });
      applied = true;
    }
    if (
      !applied &&
      treatment === 'lose_decoder' &&
      Object.values(s.worlds).some((w) => w.archive.length >= 2)
    ) {
      apply(s, { kind: 'lose_decoder' });
      applied = true;
    }
    stepSystem(s);
  }
  if (beforeCommit) await beforeCommit();
  return Boolean(
    await db.eval(
      `
 if tonumber(redis.call('zscore',KEYS[1],ARGV[1]))~=tonumber(ARGV[2]) then return 0 end
 redis.call('hset',KEYS[2],ARGV[3],ARGV[4])
 redis.call('zrem',KEYS[1],ARGV[1])
 return 1`,
      2,
      'work',
      'study:' + id + ':results',
      job,
      deadline,
      seed + ':' + treatment,
      json({ owner, seed, treatment, applied, ...summarize(s) }),
    ),
  );
}

async function getStudy(db, id) {
  const raw = await db.get('study:' + id);
  if (!raw) return null;
  const meta = JSON.parse(raw);
  const results = Object.values(await db.hgetall('study:' + id + ':results')).map((x) => JSON.parse(x));
  return { ...meta, done: results.length, results };
}

module.exports = {
  connect,
  ensureBranch,
  readTape,
  snapshot,
  advanceBranch,
  enqueueCommand,
  forkBranch,
  replay,
  createStudy,
  processOneStudyJob,
  getStudy,
};
