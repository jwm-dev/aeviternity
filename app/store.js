const { randomUUID } = require('node:crypto');
const Redis = require('ioredis');
const { createGarden, DT } = require('./model');
const worlds = ['living', 'control'];
const seed = 814,
  sites = createGarden(seed).nodes;
const json = JSON.stringify;
function connect(addr = process.env.REDIS_ADDR || '127.0.0.1:6379', prefix = 'ae1:') {
  const [host, port] = addr.split(':');
  const db = new Redis({
    host,
    port: Number(port),
    password: process.env.REDIS_PASSWORD,
    keyPrefix: prefix,
    enableOfflineQueue: false,
    commandTimeout: 1400,
    maxRetriesPerRequest: 1,
  });
  db.on('error', () => {});
  return db;
}
// Keyed leases expire on crash. Compare the random owner token inside the same
// Redis transaction as the checkpoint write so a late worker cannot overwrite it.
const commitScript = `
 if redis.call("GET",KEYS[1])~=ARGV[1] then return 0 end
 redis.call("MSET",KEYS[2],ARGV[2],KEYS[3],ARGV[3],KEYS[6],ARGV[7])
 if tonumber(ARGV[4])>0 then redis.call("LTRIM",KEYS[4],ARGV[4],-1) end
 if ARGV[5]~="" then redis.call("SET",KEYS[5],ARGV[5]) end
 redis.call("PSETEX",KEYS[1],ARGV[6],"cooldown")
 return 1`;
async function advanceWorld(db, name, owner, interval = 2000, beforeCommit) {
  const id = randomUUID(),
    keys = ['lease', 'state', 'view', 'inbox', 'history', 'tick'].map((v) => name + ':' + v);
  const other = name === 'living' ? 'control' : 'living';
  // A barrier keeps the independent jobs within one tick of each other.
  const claimed = await db.eval(
    `
 if tonumber(redis.call("GET",KEYS[2]) or "0")>tonumber(redis.call("GET",KEYS[3]) or "0") then return 0 end
 return redis.call("SET",KEYS[1],ARGV[1],"PX",10000,"NX")`,
    3,
    keys[0],
    keys[5],
    other + ':tick',
    id,
  );
  if (!claimed) return false;
  const [raw, mail] = await Promise.all([db.get(keys[1]), db.lrange(keys[3], 0, 15)]);
  const previous = JSON.parse(raw);
  const garden = createGarden(seed, previous?.checkpoint);
  const prior = previous ? garden.frame().states.length : null;
  const orders = previous?.orders || [];
  for (const msg of mail) {
    const order = JSON.parse(msg);
    const star = sites[order.from];
    const delay = Math.max(1, Math.ceil(Math.hypot(star.x, star.y) / DT));
    orders.push({ ...order, sent: previous.checkpoint.k, due: previous.checkpoint.k + delay });
  }
  // Build the initial historical record once. After this only one decade per lease.
  let archive;
  if (!previous) {
    archive = [garden.frame()];
    for (let t = 1; t <= 1120; t++) {
      garden.step();
      if (t % 8 === 0) archive.push(garden.frame());
    }
  } else garden.step(orders);
  const checkpoint = garden.save(),
    frame = garden.frame();
  let stride = previous?.stride || 8;
  if (previous && frame.k % stride === 0) {
    archive = JSON.parse(await db.get(keys[4]));
    archive.push(frame);
    if (archive.length > 480) {
      archive = archive.filter((_, i) => i % 2 === 0);
      stride *= 2;
    }
  }
  const recent = orders
    .filter((o) => !o.result || o.result === 'Launched' || frame.k - o.sent < 250)
    .slice(-256);
  const view = {
    owner,
    prior,
    frame,
    orders: recent,
    arrivals: checkpoint.arrivals,
    time: Date.now(),
    stride,
  };
  if (beforeCommit) await beforeCommit();
  const ok = await db.eval(
    commitScript,
    keys.length,
    ...keys,
    id,
    json({ checkpoint, orders: recent, stride }),
    json(view),
    mail.length,
    archive ? json(archive) : '',
    interval,
    frame.k,
  );
  if (ok && (!previous || frame.k % 25 === 0 || mail.length))
    console.log(name, 'tick', frame.k, 'active', frame.states.length, 'signals', mail.length);
  return Boolean(ok);
}
async function enqueue(db, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || !sites[from]?.links.some((l) => l.i === to))
    return null;
  const order = { id: randomUUID().slice(0, 12), from, to };
  const result = await db.eval(
    `
 if redis.call("EXISTS",KEYS[2])==0 or redis.call("LLEN",KEYS[1])>=16 then return 0 end
 if not redis.call("SET",KEYS[3],"1","NX","EX",6) then return 0 end
 redis.call("RPUSH",KEYS[1],ARGV[1])
 redis.call("SET",KEYS[4],ARGV[1])
 return 1`,
    4,
    'living:inbox',
    'living:state',
    'rate:' + from,
    'dispatch:' + order.id,
    json(order),
  );
  return result ? order : false;
}
module.exports = { worlds, connect, advanceWorld, enqueue, sites };
