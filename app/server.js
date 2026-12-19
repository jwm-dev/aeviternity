// Stateless HTTP API + worker entrypoint for Aeviternity 2.0.
const http = require('node:http');
const { hostname } = require('node:os');
const { gzipSync } = require('node:zlib');
const { readFileSync } = require('node:fs');
const {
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
} = require('./store');

const host = hostname();

function bundle() {
  return readFileSync(__dirname + '/web/index.html', 'utf8').replace('/*CODE*/', () =>
    ['kernel', 'story', 'clock', 'record', 'web/render', 'web/ui']
      .map((name) =>
        readFileSync(__dirname + '/' + name + '.js', 'utf8')
          .replace(/if \(typeof module !== 'undefined' && module\.exports\) \{[\s\S]*?\n\}/g, '')
          .replace(/if \(typeof module !== 'undefined' && module\.exports\) module\.exports = .*/g, ''),
      )
      .join('\n;\n'),
  );
}

async function readJsonBody(req, maxBytes = 2048) {
  const ct = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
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

      if (req.method === 'POST') {
        const parsed = await readJsonBody(req);
        if (parsed.error) return send(parsed.status, { error: parsed.error });
        const body = parsed.data;

        if (path === '/api/intervene') {
          const branch = body.branch || 'main';
          const out = await enqueueCommand(db, branch, body);
          if (out.error) return send(out.status, { error: out.error });
          return send(202, out.receipt);
        }
        if (path === '/api/fork') {
          const out = await forkBranch(db, body);
          if (out.error) return send(out.status, { error: out.error });
          return send(201, out);
        }
        if (path === '/api/reset') {
          const seed = Number.isInteger(body.seed) ? body.seed : 814;
          const out = await resetMain(db, seed);
          return send(200, out.receipt);
        }
        if (path === '/api/study') {
          const out = await createStudy(db, body.seed || 814, body.count || 12, body.ticks || 75);
          return send(202, out);
        }
        return send(404, { error: 'Unknown path' });
      }

      if (req.method !== 'GET') return send(405, { error: 'Unsupported method' });

      if (path === '/') return send(200, html, 'text/html');
      if (path === '/favicon.ico') return send(204, '');

      if (path === '/api/status') {
        const [mv, fv, qLen] = await Promise.all([
          db.get(branchKeys('main')[2]),
          db.get(branchKeys('fork')[2]),
          db.llen('study:queue'),
        ]);
        const mainView = mv ? JSON.parse(mv) : null;
        const forkView = fv ? JSON.parse(fv) : null;
        if (!mainView) return send(503, { error: 'Initializing kernel at t=0' });
        const summ = (v) => ({
          worker: v.owner,
          tick: v.frame.tick,
          tYears: v.frame.tYears,
          regime: v.frame.regime,
          maxTier: v.frame.maxTier,
          occupiedWells: v.frame.occupiedWells,
          driftErr: v.frame.driftErr,
          paused: v.paused,
          speed: v.speed,
          updated: v.time,
        });
        return send(200, {
          replica: host,
          studyQueue: qLen,
          main: summ(mainView),
          fork: forkView ? summ(forkView) : null,
        });
      }

      if (path === '/api/state') {
        const branch = url.searchParams.get('branch') === 'fork' ? 'fork' : 'main';
        const bk = branchKeys(branch);
        const fk = branchKeys('fork');
        const [rawView, rawHist, rawOtherHist, rawMainPaused, rawMainSpeed] = await db.mget(
          bk[2],
          bk[4],
          branch === 'main' ? fk[4] : branchKeys('main')[4],
          bk[6],
          bk[7],
        );
        if (!rawView) return send(branch === 'fork' ? 404 : 503, { error: 'Branch unavailable' });
        const view = JSON.parse(rawView);
        const history = rawHist ? JSON.parse(rawHist) : [view.frame];
        const otherHistory = rawOtherHist ? JSON.parse(rawOtherHist) : [];
        return send(200, {
          replica: host,
          branch,
          owner: view.owner,
          updated: view.time,
          paused: rawMainPaused === '1',
          speed: Math.max(1, Math.min(16, Number(rawMainSpeed) || 1)),
          frame: view.frame,
          state: view.state,
          record: view.record,
          history,
          otherHistory,
        });
      }

      if (path === '/api/record') {
        const branch = url.searchParams.get('branch') === 'fork' ? 'fork' : 'main';
        const raw = await db.get(branchKeys(branch)[2]);
        if (!raw) return send(404, { error: 'Branch unavailable' });
        const v = JSON.parse(raw);
        return send(200, { branch, tick: v.frame.tick, record: v.record });
      }

      if (path === '/api/csv') {
        const branch = url.searchParams.get('branch') === 'fork' ? 'fork' : 'main';
        const bk = branchKeys(branch);
        const [rawState, rawHist] = await db.mget(bk[1], bk[4]);
        if (!rawState) return send(404, { error: 'Branch unavailable' });
        const state = JSON.parse(rawState);
        const hist = rawHist ? JSON.parse(rawHist) : [];
        res.setHeader('Content-Disposition', `attachment; filename="aeviternity-${branch}-t${state.tick}.csv"`);
        return send(200, buildCsv(state, hist), 'text/csv');
      }

      if (/^\/api\/receipts\/[a-f0-9-]{12}$/.test(path)) {
        const id = path.split('/').at(-1);
        const rec = await db.get('receipt:' + id);
        return rec ? send(200, rec) : send(404, { error: 'Unknown receipt' });
      }

      if (/^\/api\/studies\/[a-f0-9-]{10}$/.test(path)) {
        const id = path.split('/').at(-1);
        const st = await getStudy(db, id);
        return st ? send(200, st) : send(404, { error: 'Unknown study' });
      }

      return send(404, { error: 'Unknown path' });
    } catch {
      return send(503, { error: 'Storage unavailable' });
    }
  });
}

if (require.main === module) {
  const role = process.env.ROLE || 'api';
  const db = connect();
  db.on('ready', async () => {
    console.log('Redis connected', role, host);
    if (role === 'worker') {
      try {
        await ensureBranch(db, 'main', 814);
      } catch {}
    }
  });
  db.on('close', () => console.warn('Redis disconnected, readiness withdrawn'));

  const listener = server(db, role).listen(Number(process.env.PORT || 8080), '0.0.0.0', () =>
    console.log('Listening', role, host),
  );

  let stopping = false;
  async function run() {
    if (stopping) return;
    try {
      if (db.status === 'ready') {
        const didStudy = await processOneStudyJob(db, host);
        if (!didStudy) {
          for (const branch of ['main', 'fork']) {
            if (await advanceBranch(db, branch, host, Number(process.env.TICK_MS || 1400))) break;
          }
        }
      }
    } catch (err) {
      console.warn('Tick deferred', err.name);
    }
    setTimeout(run, 160 + Math.floor(Math.random() * 140));
  }
  if (role === 'worker') run();

  process.on('SIGTERM', () => {
    stopping = true;
    listener.close(() => {
      db.disconnect();
      process.exit(0);
    });
  });
}

module.exports = { server, bundle };
