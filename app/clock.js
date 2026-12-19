const {
  createState,
  rand,
  clamp,
  sampleCosmos,
  Myr,
  event,
  once,
  first,
  stellar,
  terrain,
  climate,
  introduce,
  tide,
  ecology,
  culture,
  train,
  habitat,
  distance,
} = require('./kernel');
const cost = 22,
  speed = 0.005;
const alive = (s, id) => s.nodes.find((a) => a.site === id && a.alive);
const light = (s, a, b) => distance(s.clouds[a], s.clouds[b]);
function routes(s, site) {
  return s.clouds
    .filter(
      (a) =>
        a.i !== site &&
        a.rocks >= 0.12 &&
        a.sun?.end > s.year &&
        light(s, site, a.i) <= 15 &&
        !s.flights.some((f) => f.to === a.i),
    )
    .map((a) => ({ i: a.i, d: light(s, site, a.i) }))
    .sort((a, b) => a.d - b.d);
}
function receipt(s, id, status, detail) {
  if (id) s.receipts[id] = { status, detail, year: s.year, tick: s.tick };
}
function launch(s, site, to, id) {
  const n = alive(s, site),
    path = n && routes(s, site).find((a) => a.i === to);
  if (!n || !path || n.energy < cost || n.ore < 1 || n.cover < 0.42) {
    receipt(s, id, 'rejected', 'No viable route, reserve or living stock');
    return false;
  }
  n.energy -= cost;
  n.ore--;
  n.cover -= 0.14;
  s.ledger.spent += cost;
  n.sent.push(to);
  const f = {
    from: site,
    to,
    depart: s.year,
    due: s.year + path.d / speed,
    root: n.root,
    calibration: n.controller.calibration,
    weights: n.controller.weights.slice(),
    request: id || null,
    ore: 1,
  };
  f.anchor = event(
    s,
    'launch',
    'A living cargo leaves S' + site,
    'Family ' + n.root + ' travels ' + path.d.toFixed(1) + ' ly to S' + to + ' with a local forecast.',
    'n' + site,
    n.anchor,
  );
  s.flights.push(f);
  receipt(s, id, 'launched', 'En route to S' + to);
  return true;
}
function transmit(s, from, to, kind, id = null, target = null) {
  const n = alive(s, from);
  if (!n || n.energy < 1 || from === to || !s.clouds[to]) {
    receipt(s, id, 'rejected', 'Emitter unavailable');
    return false;
  }
  n.energy--;
  s.ledger.spent++;
  s.messages.push({
    kind,
    from,
    to,
    id,
    target,
    year: s.year,
    due: s.year + light(s, from, to),
    anchor: n.anchor,
    weights: n.controller.weights.slice(),
    n: n.controller.n,
  });
  receipt(s, id, 'sent', 'Signal in flight');
  return true;
}
function deliver(s) {
  const due = (f) => f.due <= s.year + 1e-5;
  for (const f of s.flights.filter(due)) {
    const cloud = s.clouds[f.to];
    const failed = cloud.sun.end <= s.year || rand(s.seed, f.from, f.to, Math.floor(f.depart)) < 0.12;
    if (failed) {
      s.losses++;
      s.ledger.lost += f.ore;
      receipt(s, f.request, 'lost', 'Landing failed');
      event(
        s,
        'lost',
        'A carrier falls silent',
        'The transfer to S' + f.to + ' was lost.',
        'n' + f.to,
        f.anchor,
      );
      continue;
    }
    let n = alive(s, f.to);
    if (n) {
      n.water = clamp(n.water + 0.4);
      n.ore += f.ore;
    } else {
      n = habitat(s, f.to, f.from, f, f, f.ore);
      s.nodes.push(n);
    }
    const id = event(
      s,
      'land',
      'Family ' + f.root + ' reaches S' + f.to,
      'A different coast receives the inherited tide model. Its timing must be learned again.',
      'n' + f.to,
      f.anchor,
    );
    n.anchor = id;
    s.deliveries.push({ from: f.from, to: f.to, year: s.year, id });
    receipt(s, f.request, 'arrived', 'Living cargo received at S' + f.to);
  }
  s.flights = s.flights.filter((f) => !due(f));
  const arrivals = s.messages.filter(due);
  s.messages = s.messages.filter((f) => !due(f));
  for (const a of arrivals) {
    const n = alive(s, a.to);
    if (!n) {
      receipt(s, a.id, 'lost', 'Receiver dark');
      continue;
    }
    if (a.kind === 'order') {
      launch(s, a.to, a.target, a.id);
      continue;
    }
    // Evaluate the incoming policy against the next local sample before adopting.
    n.received++;
    s.returns++;
    n.lastService = s.year;
    n.resilience = clamp(n.resilience + 0.45);
    n.candidate = a.weights;
    n.source = a.from;
    n.copies ??= {};
    // Preserve the received observation even when the candidate becomes
    // the live controller and subsequent local training changes its weights.
    n.copies[a.from] = { received: s.year, weights: a.weights.slice() };
    const entry = event(
      s,
      'return',
      (a.kind === 'share' ? 'A practice travels to S' : 'Light returns to S') + a.to,
      'S' + a.from + ' sent its calibration. Local water demand will test it.',
      'n' + a.to,
      a.anchor,
    );
    if (a.kind === 'share') {
      n.inheritedAid = entry;
      n.aidSource = a.from;
    }
    receipt(s, a.id, 'arrived', 'Calibration received');
  }
}
function network(s) {
  const w = s.world;
  for (const n of s.nodes) {
    if (!n.alive) continue;
    const a = s.clouds[n.site],
      dt = s.dt / 25;
    const x = s.year / 33 + rand(s.seed, n.site, 4) * 6;
    // Different coasts drift through overlapping tidal regimes. A policy
    // learned elsewhere can be useful when local forcing changes.
    const lag = 0.72 + rand(s.seed, n.site, 51) * 0.9 + 1.05 * Math.sin(s.year / 410 + n.site);
    const row = { x: [1, Math.sin(x), Math.cos(x), 0], y: 0.32 * Math.sin(x + lag), prev: n.last || 0 };
    function predict(v) {
      return clamp(
        v.reduce((sum, r, i) => sum + r * row.x[i], 0),
        -0.5,
        0.5,
      );
    }
    if (n.candidate) {
      if (Math.abs(predict(n.candidate) - row.y) < Math.abs(predict(n.controller.weights) - row.y)) {
        n.savedError =
          (n.savedError || 0) +
          Math.abs(predict(n.controller.weights) - row.y) -
          Math.abs(predict(n.candidate) - row.y);
        n.controller.weights = n.candidate;
        n.helpedBy = n.source;
        once(
          s,
          'mutual',
          'A descendant repairs the forecast',
          'A returning calibration beat the local prediction. A garden now uses knowledge from its own descendants.',
          'n' + n.site,
          s.events.findLast((e) => e.kind === 'return' && e.subject === 'n' + n.site)?.id,
        );
      }
      n.candidate = null;
    }
    const error = Math.abs(row.y - predict(n.controller.weights));
    train(n.controller, row);
    n.last = row.y;
    n.cycles++;
    const work =
      dt *
      (a.sun.mass ** 2 * 3.9 * n.cover +
        (n.site === s.host ? Math.min(2.2, (w.power || 0) * 0.12) : 0));
    if (n.site === s.host && w.power > 0) {
      const draw = Math.min(w.power, dt * Math.min(2.2, w.power * 0.12));
      w.power -= draw;
      n.energy += draw;
      const local = dt * a.sun.mass ** 2 * 3.9 * n.cover;
      n.energy += local;
      s.ledger.work += local;
    } else {
      n.energy += work;
      s.ledger.work += work;
    }
    const spend = Math.min(n.energy, dt * (1.2 + error));
    n.energy -= spend;
    s.ledger.spent += spend;
    n.water = clamp(n.water + dt * (0.084 * a.water + 0.04 - 0.21 * error - 0.034 * n.cover));
    n.cover = clamp(
      n.cover +
        dt *
          (0.12 * n.cover * (1 - n.cover) * n.water -
            0.11 * (n.water < 0.08) -
            0.055 * (n.energy === 0)),
    );
    // Independent power shocks. A forecast from a different sky can
    // supply redundancy, but only while a received copy is maintained.
    const previousBin = Math.floor((s.year - s.dt) / 700);
    const bin = Math.floor(s.year / 700);
    if (bin !== previousBin && s.year - n.born > 800 && rand(s.seed, n.site, bin, 539) < 0.085) {
      n.water = Math.max(0, n.water - 0.66);
      n.cover = Math.max(0, n.cover - 0.45);
      n.fault = s.year;
    }
    if (n.resilience > 0 && n.energy >= 1) {
      const budget = Math.min(dt * 0.15, n.energy);
      n.energy -= budget;
      s.ledger.spent += budget;
      n.resilience = clamp(n.resilience - 0.0018 * dt);
      if (n.fault && n.fault > n.born && s.year - n.fault < 120 && n.water < 0.6 && n.energy > 3) {
        n.water = clamp(n.water + 0.31 * n.resilience);
        n.cover = clamp(n.cover + 0.1 * n.resilience);
        n.energy -= 3;
        s.ledger.spent += 3;
        n.service++;
        n.recovery = s.year;
        n.restoration = event(
          s,
          'restore',
          'Water flows again at S' + n.site,
          'An incoming copy and three units of local work restored the damaged circulation system.',
          'n' + n.site,
          s.events.findLast((e) => e.kind === 'return' && e.subject === 'n' + n.site)?.id,
        );
        if (n.inheritedAid && n.copies[n.aidSource]?.received >= n.fault - 4200) {
          const copy = n.copies[n.aidSource];
          const accuracy = 1 - Math.abs(predict(copy.weights) - row.y);
          n.water = clamp(n.water + 0.1 * accuracy);
          n.renewed = s.year;
          n.renewAnchor = event(
            s,
            'renew',
            'A chain of care outlives its makers',
            'S' +
              n.site +
              ' used a copy passed on by a previously repaired garden. Matter has carried a practice across three coasts and back into living water.',
            'n' + n.site,
            n.inheritedAid,
          );
        }
        once(
          s,
          'care',
          'A distant copy restores water',
          'A returning controller restored water after a power shock at S' + n.site + '.',
          'n' + n.site,
          s.events.findLast((e) => e.kind === 'return' && e.subject === 'n' + n.site)?.id,
        );
      }
    }
    if (n.cover <= 0.04 || a.sun.end < s.year) {
      n.alive = false;
      event(
        s,
        'dark',
        'S' + n.site + ' goes dark',
        'Loss of water or power ended local maintenance. Its earlier departures continue.',
        'n' + n.site,
        n.anchor,
      );
      continue;
    }
    if (n.ore < 3 && n.energy > 5 && (a.extracted || 0) < Math.floor(a.rocks * 90)) {
      n.ore++;
      a.extracted = (a.extracted || 0) + 1;
      n.energy -= 3;
      s.ledger.mined++;
      s.ledger.spent += 3;
    }
    if (n.site === s.host && w.population && w.power > 1 && w.device.health < 0.9) {
      w.power--;
      s.ledger.spent++;
      w.device.health = 1;
      w.device.repairs++;
    }
    if (
      n.from !== null &&
      (!n.replied || s.year - n.replied > 4200) &&
      n.controller.n >= 5 &&
      n.energy > 2 &&
      !s.flags.quiet &&
      alive(s, n.from)
    ) {
      if (transmit(s, n.site, n.from, 'return')) n.replied = s.year;
    }
    // A repaired site can pass the working policy to the next coast.
    // It only knows addresses in its own log. Each signal incurs a cost
    // and a light-time delay. A failed receiver cannot complete a chain.
    if (n.service && n.energy >= 5 && !s.flags.quiet && n.recovery > (n.forwarded || 0)) {
      const peer =
        n.sent.find((site) => site !== n.source && !n.copies?.[site]) ??
        n.sent.find((site) => site !== n.source);
      if (peer != null && transmit(s, n.site, peer, 'share')) {
        n.forwarded = s.year;
        const signal = s.messages.at(-1);
        signal.anchor = event(
          s,
          'weave',
          'A repaired garden teaches another',
          'After restoring water, S' +
            n.site +
            ' spent energy to share its controller with S' +
            peer +
            '. The receiver must still be there when the light arrives.',
          'n' + n.site,
          n.renewed === n.recovery ? n.renewAnchor : n.restoration,
        );
      }
    }
    if (n.energy >= cost + 4 && n.ore && n.cover > 0.48 && !s.flags.hold) {
      const r = routes(s, n.site).find((b) => !alive(s, b.i) && !n.sent.includes(b.i));
      if (r) launch(s, n.site, r.i);
    }
  }
}
const actions = [
  'isolate',
  'teachers',
  'inlet',
  'scramble',
  'impact',
  'sterile',
  'preserve',
  'silence',
  'reserve',
  'relay',
  'message',
  'cold',
  'orbit',
  'archive',
  'dust',
];
function apply(s, c) {
  const w = s.world,
    k = c.kind,
    p = c.params || {},
    id = c.id;
  if (k === 'relay' || k === 'message') {
    if (!s.nodes.length || !Number.isInteger(p.to) || !Number.isInteger(p.from))
      return receipt(s, id, 'rejected', 'No emitter');
    if (k === 'message') return transmit(s, p.from, p.to, 'return', id);
    if (p.from !== s.host) return transmit(s, s.host, p.from, 'order', id, p.to);
    return launch(s, p.from, p.to, id);
  }
  if (k === 'dust' && s.host === null) s.options.zYield = 0;
  else if (!w) return receipt(s, id, 'rejected', 'No coast');
  else if (k === 'inlet') s.flags.closed = !s.flags.closed;
  else if (k === 'scramble') s.flags.scramble = !s.flags.scramble;
  else if (k === 'sterile') {
    s.flags.sterile = true;
    w.mat = [];
    w.source = 0;
  } else if (k === 'impact') {
    w.ash = 1;
    w.animals = w.animals.filter((a) => rand(s.seed, a.id, s.tick) > 0.79);
    w.mat = w.mat.filter((a) => rand(s.seed, a.id, s.tick) > 0.55);
    for (const i in w.forest) w.forest[i] *= 0.22;
    for (const t of w.towns) {
      t.food *= 0.14;
      t.families = Math.floor(t.families * 0.4);
    }
  } else if (k === 'preserve') s.flags.solar = !s.flags.solar;
  else if (k === 'silence') s.flags.quiet = !s.flags.quiet;
  else if (k === 'reserve') s.flags.hold = !s.flags.hold;
  else if (k === 'cold') s.clouds[s.host].orbit *= 1.37;
  else if (k === 'orbit') s.clouds[s.host].orbit *= 0.79;
  else if (k === 'isolate') s.flags.isolated = !s.flags.isolated;
  else if (k === 'teachers') {
    s.flags.noTeachers = true;
    const tutors = new Set(w.animals.map((a) => a.teacher).filter(Boolean));
    w.animals = w.animals.filter((a) => !tutors.has(a.id));
    for (const t of w.towns) t.practice = false;
  } else if (k === 'archive') {
    s.flags.archiveLost = true;
    w.archive = [];
  } else return receipt(s, id, 'rejected', 'Action unavailable');
  event(
    s,
    'change',
    {
      teachers: 'The gauge keepers disappear',
      isolate: s.flags.isolated ? 'Exchange routes close' : 'Exchange routes reopen',
      dust: 'No stellar metal yield',
      inlet: s.flags.closed ? 'The channel closes' : 'The tide returns',
      scramble: 'The tidal cue changes',
      sterile: 'The mat is lost',
      impact: 'An impact darkens the sky',
      preserve: 'The energy supply shifts',
      silence: 'A new broadcast policy',
      reserve: 'A new launch policy',
      cold: 'A wider orbit',
      orbit: 'A tighter orbit',
      archive: 'The records are lost',
    }[k],
    'A change to the conditions of this branch.',
    w ? 'coast' : 'sky',
  );
  receipt(s, id, 'applied', k);
}
function nextDt(s) {
  const w = s.world,
    y = s.year;
  let dt;
  if (y < 0.38 * Myr) dt = Math.max(0.0000057, y * 4);
  else if (y < 140 * Myr) dt = y * 0.72;
  else if (!w) dt = s.host === null ? 180 * Myr : 3 * Myr;
  else if (!first(s, 'ocean')) dt = 19 * Myr;
  else if (!w.mat.length && !first(s, 'life')) dt = 50 * Myr;
  else if (!w.animals.length && !first(s, 'sense')) dt = 65 * Myr;
  else if (!first(s, 'village')) dt = 1.2 * Myr;
  else if (!first(s, 'industry')) dt = 320;
  else if (!s.nodes.length) dt = 14;
  else dt = Math.max(0.0001, (s.nextSeason || y + 25) - y);
  for (const a of s.clouds) if (a.star && a.star.end > y) dt = Math.min(dt, a.star.end - y);
  for (const f of [...s.flights, ...s.messages]) if (f.due > y) dt = Math.min(dt, f.due - y);
  return dt;
}
function stepSystem(s, commands = []) {
  if (s.ended) return summarize(s);
  for (const c of commands) apply(s, c);
  s.dt = nextDt(s);
  s.year += s.dt;
  s.tick++;
  s.cosmos = sampleCosmos(s.year);
  stellar(s);
  if (s.world) {
    const w = s.world,
      m = terrain(s.seed);
    // Subdivide at landing or signal times without creating extra harvests.
    if (!s.nodes.length || s.year + 1e-5 >= (s.nextSeason || 0)) {
      if (climate(s)) {
        if (!s.flags.sterile) introduce(s, m);
        if (w.mat.length) tide(s, m);
      } else if (w.mat.length) {
        w.source = 0;
        w.mat = w.mat.filter((a) => rand(s.seed, s.tick, a.id) > 0.22);
      }
      if (first(s, 'air')) ecology(s, m);
      if (w.towns.length || w.device) culture(s, m);
      if (s.nodes.length) s.nextSeason = s.year + 25;
    }
    if (s.nodes.length) network(s);
    deliver(s);
  }
  if (s.nodes.length) {
    const origin = s.clouds[s.host];
    for (const node of s.nodes) {
      if (!node.alive || s.flags.quiet) continue;
      const arrival = s.year + distance(origin, s.clouds[node.site]);
      if (!node.beacon || s.year - node.beacon > 80) {
        node.beacon = s.year;
        s.traces.push({ site: node.site, sent: s.year, arrival, cover: node.cover, root: node.root });
      }
    }
    s.traces = s.traces.filter((t) => s.year - t.sent < 380);
  }
  if (s.year > 35e9 || s.tick >= 4096) {
    s.ended = true;
    event(
      s,
      'limit',
      'End of the observation window',
      'The numerical run has reached its storage or physical modeling horizon. Its history is preserved.',
      'sky',
    );
  }
  return summarize(s);
}
function runTicks(s, count) {
  for (let i = 0; i < count && !s.ended; i++) stepSystem(s);
  return s;
}
function summarize(s) {
  const w = s.world;
  return {
    tick: s.tick,
    year: s.year,
    rocky: s.clouds.filter((a) => a.rocks >= 0.12).length,
    oxygen: w?.oxygen || 0,
    mat: w?.mat.length || 0,
    families: new Set(w?.mat.map((a) => a.root)).size,
    canopy: w?.biomass || 0,
    animals: w?.animals.length || 0,
    population: w?.population || 0,
    records: w?.archive.length || 0,
    learned: w?.device?.n || 0,
    gardens: s.nodes.filter((a) => a.alive).length,
    flights: s.flights.length,
    returns: s.returns,
    losses: s.losses,
  };
}
module.exports = {
  createState,
  nextDt,
  actions,
  stepSystem,
  apply,
  runTicks,
  summarize,
  routes,
  light,
  alive,
  cost,
  speed,
};
