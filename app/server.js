const http = require('node:http');
const { hostname } = require('node:os');
const { gzipSync } = require('node:zlib');
const { readFileSync } = require('node:fs');
const { worlds, connect, advanceWorld, enqueue } = require('./store');
const host = hostname();
const bundle = () =>
  readFileSync(__dirname + '/web/index.html', 'utf8').replace('/*CODE*/', () =>
    ['model', 'web/art', 'web/observations', 'web/notes', 'web/flight', 'web/viewer']
      .map((x) => readFileSync(__dirname + '/' + x + '.js', 'utf8'))
      .join('\n;\n'),
  );
function server(db, role = 'api') {
  const html = role === 'api' ? bundle() : '';
  return http.createServer(async (req, res) => {
    const path = req.url;
    const send = (code, data, type = 'application/json') => {
      let body = typeof data === 'string' ? data : JSON.stringify(data);
      res.setHeader('Content-Type', type + '; charset=utf-8');
      res.setHeader('X-Replica', host);
      res.setHeader('Cache-Control', 'no-store');
      if (body.length > 2000 && req.headers['accept-encoding']?.includes('gzip')) {
        res.setHeader('Content-Encoding', 'gzip');
        body = gzipSync(body, { level: 2 });
      }
      res.writeHead(code);
      res.end(body);
    };
    try {
      if (path === '/healthz') return send(200, { alive: true, role });
      if (path === '/ready') {
        await db.ping();
        return send(200, { ready: true, role });
      }
      if (role !== 'api') return send(404, { error: 'worker' });
      if (req.method === 'POST' && path === '/api/signals') {
        if (
          req.headers['content-type'] !== 'application/json' ||
          Number(req.headers['content-length']) > 256
        )
          return send(400, { error: 'Use a small JSON request' });
        let body = '';
        for await (const part of req) {
          body += part;
          if (body.length > 256) return send(413, { error: 'Too large' });
        }
        let order;
        try {
          order = JSON.parse(body);
        } catch {
          return send(400, { error: 'Invalid JSON' });
        }
        const item = await enqueue(db, order?.from, order?.to);
        if (item === null) return send(422, { error: 'Select a suitable site within ten light-years' });
        if (!item) return send(429, { error: 'Transmitter busy. Try again in six seconds.' });
        console.log('Queued', item.id, item.from, 'to', item.to);
        return send(202, item);
      }
      if (req.method !== 'GET') return send(405, { error: 'Unsupported method' });
      if (path === '/') return send(200, html, 'text/html');
      if (path === '/favicon.ico') return send(204, '');
      if (/^\/api\/signals\/[a-f0-9-]{12}$/.test(path)) {
        const record = await db.get('dispatch:' + path.split('/').at(-1));
        return record ? send(200, record) : send(404, { error: 'Unknown dispatch' });
      }
      if (['/api/status', '/api/live', '/api/history'].includes(path)) {
        const [live, base, history] = (
          await db.mget(
            'living:view',
            'control:view',
            ...(path === '/api/history' ? ['living:history'] : []),
          )
        ).map((x) => JSON.parse(x));
        if (!live || !base) return send(503, { error: 'Computing initial conditions' });
        const summary = (v) => ({
          worker: v.owner,
          tick: v.frame.k,
          active: v.frame.states.length,
          updated: v.time,
        });
        const data = { replica: host, living: summary(live), control: summary(base) };
        const year = Math.min(live.frame.k, base.frame.k);
        for (const [key, v] of [
          ['living', live],
          ['control', base],
        ])
          if (v.frame.k > year) {
            data[key].tick = year;
            data[key].active = v.prior;
          }
        if (path !== '/api/status')
          Object.assign(data, { live, history, controlKept: base.frame.kept });
        return send(200, data);
      }
      return send(404, { error: 'Unknown path' });
    } catch {
      return send(503, { error: 'Storage unavailable' });
    }
  });
}
if (require.main === module) {
  const role = process.env.ROLE || 'api',
    db = connect();
  db.on('ready', () => console.log('Redis connected', role, host));
  db.on('close', () => console.warn('Redis disconnected, readiness withdrawn'));
  const listener = server(db, role).listen(Number(process.env.PORT || 8080), '0.0.0.0', () =>
    console.log('Listening', role, host),
  );
  let stopping = false;
  async function run() {
    if (stopping) return;
    try {
      if (db.status === 'ready') {
        for (const name of worlds)
          if (await advanceWorld(db, name, host, Number(process.env.TICK_MS || 2000))) break;
      }
    } catch (err) {
      console.warn('Tick deferred', err.name);
    }
    setTimeout(run, 250 + Math.random() * 180);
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
