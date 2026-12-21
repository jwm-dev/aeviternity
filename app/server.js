// Stateless HTTP API + worker entrypoint for Aeviternity 5.
const http = require('node:http');
const { hostname } = require('node:os');
const { gzipSync } = require('node:zlib');
const { readFileSync } = require('node:fs');
const {
  connect,
  ensureBranch,
  advanceBranch,
  enqueueCommand,
  forkBranch,
  readTape,
  snapshot,
  createStudy,
  processOneStudyJob,
  getStudy,
} = require('./store');
const { summarize, generateChoices, observeFrom, filterRecord } = require('./sim');

const host = hostname();

function bundle() {
  const parts = [
    'core',
    'cosmos',
    'biosphere',
    'society',
    'galaxy',
    'mantle',
    'record',
    'sim',
    'web/audio',
    'web/render',
    'web/ui',
  ].map(
    (name) =>
      'modules["./' +
      name +
      '"]=(module,require)=>{\n' +
      readFileSync(__dirname + '/' + name + '.js', 'utf8') +
      '\n};',
  );
  const src =
    '(()=>{const modules={},cache={};function norm(from,req){if(!req.startsWith("."))return req;const base=from.split("/").slice(0,-1).filter((p)=>p&&p!==".");for(const p of req.split("/")){if(p==="."||!p)continue;if(p==="..")base.pop();else base.push(p)}return "./"+base.join("/")}function makeReq(from){return (r)=>load(norm(from,r))}function load(n){if(!cache[n]){if(!modules[n])throw Error("Missing module: "+n);const m={exports:{}};cache[n]=m;modules[n](m,makeReq(n))}return cache[n].exports}' +
    parts.join('\n') +
    "load('./web/ui')})();";
  return readFileSync(__dirname + '/web/index.html', 'utf8').replace('/*CODE*/', () => src);
}

async function readJsonBody(req, maxBytes = 4096) {
  const ct = String(req.headers['content-type'] || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (ct !== 'application/json') return { error: 'Content-Type must be application/json', status: 400 };
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > maxBytes) return { error: 'Request too large', status: 413 };
  }
  try {
    return { data: JSON.parse(body || '{}') };
  } catch {
    return { error: 'Invalid JSON', status: 400 };
  }
}

function parseObserver(str) {
  if (!str || str === 'aevum') return null;
  if (str === 'finite') return { kind: 'finite' };
  const parts = str.split(':');
  if (parts[0] === 'region' && Number.isInteger(Number(parts[1]))) {
    return { kind: 'region', id: Number(parts[1]) };
  }
  if (parts[0] === 'animal' && parts.length === 3) {
    return { kind: 'animal', worldId: Number(parts[1]), id: Number(parts[2]) };
  }
  if (parts[0] === 'machine' && parts.length === 3) {
    return { kind: 'machine', worldId: Number(parts[1]), id: Number(parts[2]) };
  }
  return null;
}

function server(db, role = 'api') {
  const html = role === 'api' ? bundle() : '';
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const send = (code, data, type = 'application/json') => {
      let body = typeof data === 'string' ? data : JSON.stringify(data);
      res.setHeader('Content-Type', type + '; charset=utf-8');
      res.setHeader('X-Replica', host);
      res.setHeader('Cache-Control', 'no-store');
      if (body.length > 2000 && String(req.headers['accept-encoding'] || '').includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        body = gzipSync(body, { level: 2 });
      }
      res.writeHead(code);
      res.end(body);
    };

    try {
      if (path === '/healthz') return send(200, { alive: true, role, replica: host });
      if (path === '/ready') {
        await db.ping();
        return send(200, { ready: true, role, replica: host });
      }
      if (role !== 'api') return send(404, { error: 'worker process' });

      const branch = url.searchParams.get('branch') || 'main';
      const answer = (v, status = 200) =>
        v ? send(status, v) : send(404, { error: 'Unavailable run or action' });

      if (req.method === 'POST') {
        const parsed = await readJsonBody(req);
        if (parsed.error) return send(parsed.status, { error: parsed.error });
        const b = parsed.data;
        if (!b || typeof b !== 'object') return send(400, { error: 'Invalid data' });
        if (path === '/api/intervene') {
          return answer(await enqueueCommand(db, b.branch || 'main', b), 202);
        }
        if (path === '/api/preview') {
          const s = await snapshot(db, b.branch || 'main', b.tick);
          if (!s) return answer(null);
          return send(200, {
            branch: b.branch || 'main',
            tick: s.tick,
            choice: generateChoices(s, b.target || null),
          });
        }
        if (path === '/api/fork' || path === '/api/new') {
          if ((await db.zcard('runs')) >= 28) {
            return send(409, {
              error: 'Local run capacity reached. Existing histories remain intact.',
            });
          }
          const opts =
            path === '/api/new'
              ? { seed: Number.isSafeInteger(b.seed) ? b.seed : 816, options: b.options || {} }
              : b;
          return answer(await forkBranch(db, opts), 201);
        }
        if (path === '/api/study') {
          if ((await db.zcard('work')) > 300) return send(429, { error: 'Study queue busy' });
          return answer(await createStudy(db, Number(b.seed) || 816, b.count, b.ticks), 202);
        }
        return send(404, { error: 'Unknown route' });
      }

      if (req.method !== 'GET') return send(405, { error: 'Unsupported method' });
      if (path === '/') return send(200, html, 'text/html');
      if (path === '/favicon.ico') return send(204, '');
      if (path === '/api/tape') return answer(await readTape(db, branch));
      if (path === '/api/runs') return send(200, await db.zrange('runs', 0, -1));
      if (path === '/api/status') {
        const t = await readTape(db, branch);
        if (!t) return send(503, { error: 'Waiting for engine' });
        return send(200, {
          branch,
          replica: host,
          worker: t.owner,
          owner: t.owner,
          tick: t.tick,
          year: t.year,
          paused: t.paused,
          schema: t.schema,
          studyQueue: await db.zcard('work'),
        });
      }
      if (path === '/api/record' || path === '/api/observe' || path === '/api/state') {
        const s = await snapshot(
          db,
          branch,
          url.searchParams.has('tick') ? Number(url.searchParams.get('tick')) : undefined,
        );
        if (!s) return answer(null);
        if (path === '/api/record') return send(200, filterRecord(s));
        if (path === '/api/observe') {
          const obs = parseObserver(url.searchParams.get('observer'));
          return send(200, observeFrom(s, obs));
        }
        return send(200, { state: s, frame: summarize(s), branch, replica: host });
      }
      if (path === '/api/csv') {
        const t = await readTape(db, branch);
        if (!t) return answer(null);
        res.setHeader('Content-Disposition', 'attachment; filename=events.csv');
        return send(
          200,
          [
            'tick,cosmic_year,event,subject,parent,scale,basis',
            ...t.events.map((e) =>
              [e.tick, e.year, e.kind, e.subject, e.parent ?? '', e.scale, e.basis].join(','),
            ),
          ].join('\n'),
          'text/csv',
        );
      }
      if (/^\/api\/receipts\/[a-f0-9]{12}$/.test(path)) {
        const raw = await db.get('receipt:' + path.split('/').pop());
        return answer(raw ? JSON.parse(raw) : null);
      }
      if (/^\/api\/studies\/[a-f0-9]{12}$/.test(path)) {
        return answer(await getStudy(db, path.split('/').pop()));
      }
      return answer(null);
    } catch (err) {
      console.warn('Request deferred', err.name);
      return send(503, { error: 'Storage unavailable' });
    }
  });
}

if (require.main === module) {
  const role = process.env.ROLE || 'api';
  const db = connect();
  db.on('ready', () => console.log('Redis connected', role, host));
  db.on('close', () => console.warn('Redis disconnected, readiness withdrawn'));
  const listener = server(db, role).listen(Number(process.env.PORT || 8080), '0.0.0.0', () =>
    console.log('Listening', role, host),
  );
  let stop = false;
  let work = 0;
  async function run() {
    if (stop) return;
    try {
      if (db.status === 'ready') {
        await ensureBranch(db);
        const due = await db.zrangebyscore('runs', 0, Date.now(), 'LIMIT', 0, 4);
        const ms = Math.max(250, Number(process.env.TICK_MS || 1200));
        for (const name of due) {
          const ok = await advanceBranch(db, name, host, ms);
          if (ok) {
            await db.zadd('runs', Date.now() + ms, name);
            break;
          }
        }
        if (++work % 3 === 0) await processOneStudyJob(db, host);
      }
    } catch (e) {
      console.warn('Tick deferred', e.name);
    }
    setTimeout(run, 100 + Math.random() * 60);
  }
  if (role === 'worker') run();
  process.on('SIGTERM', () => {
    stop = true;
    listener.close(() => {
      db.disconnect();
      process.exit(0);
    });
  });
}

module.exports = { server, bundle };
