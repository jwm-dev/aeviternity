// One representative disk per region. Each site samples one stellar association.

const { rand, Gyr, TAU, clamp, recordEvent, firstEvent } = require('./core');
const cache = new Map();
function disk(seed, id) {
  const key = seed + ':' + id;
  if (cache.has(key)) return cache.get(key);
  const sites = [];
  for (let i = 0; i < 192; i++) {
    const d = i === 0 ? 0 : Math.sqrt(rand(seed, id, i, 730));
    const angle = (i * TAU) / 3 + 4 * d + (rand(seed, id, i, 731) - 0.5) * 0.92;
    const m = 0.37 + rand(seed, id, i, 732) ** 1.6 * 1.22;
    const born = (0.66 + rand(seed, id, i, 733) ** 2 * 7 + 1.7 * d) * Gyr;
    sites.push({
      i,
      x: Math.cos(angle) * d * 47000,
      y: Math.sin(angle) * d * 47000,
      m,
      born,
      end: born + (10 * Gyr) / m ** 2.5,
      ore: rand(seed, id, i, 734),
      dust: rand(seed, id, i, 735),
      neighbors: [],
    });
  }
  for (const a of sites) {
    const distances = sites
      .filter((b) => a !== b)
      .map((b) => ({ i: b.i, d: Math.hypot(a.x - b.x, a.y - b.y) }));
    a.neighbors = distances.sort((a, b) => a.d - b.d).slice(0, 10);
  }
  if (cache.size >= 56) cache.delete(cache.keys().next().value);
  cache.set(key, sites);
  return sites;
}
function assess(a, sky, now, cargo) {
  return a.neighbors
    .map(({ i, d }) => {
      const b = sky[i];
      // A receiver sees the target d years ago. A launched ship cannot change targets.
      const seen = now - d;
      const arrival = now + d / 0.001;
      const usable = b.end - arrival;
      if (b.born > seen || usable <= 0 || b.ore < 0.19) return null;
      const score =
        (Math.min(1, usable / (26 * Gyr)) * (cargo === 'independent' ? b.ore : b.m ** 0.65)) /
        (1 + d / 12000);
      return { i, arrival, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}
function expand(s, r) {
  const sky = disk(s.seed, r.id);
  const source = s.nodes[0];
  if (!r.settlers) {
    const home = r.id === 7;
    const cargo = home
      ? s.worlds[source.site].minds[1].loadout
      : rand(s.seed, r.id, 85) > 0.5
        ? 'independent'
        : 'archived';
    r.settlers = [
      { i: 0, parent: null, launched: s.year, arrival: s.year, next: s.year + 12e6, cargo, generation: 0 },
    ];
    r.homeEnd = home ? s.clouds[source.site].sun.end : Math.max(s.year + 2 * Gyr, sky[0].end);
    r.sourceWorld = home ? source.site : null;
  }
  const taken = new Set(r.settlers.map((p) => p.i));
  let active = 0,
    lost = 0,
    light = 0,
    occupied = 0,
    inFlight = 0;
  for (const b of sky) if (b.born <= s.year && b.end > s.year) light += b.m ** 3.45;

  for (const p of r.settlers.slice()) {
    if (p.arrival > s.year) {
      inFlight++;
      continue;
    }
    const a = sky[p.i],
      end = p.i ? a.end : r.homeEnd;
    if (s.year >= end) {
      p.lost = end;
      lost++;
      continue;
    }
    active++;
    occupied += a.m ** 3.45;
    if (s.flags.hold || p.next > s.year || !r.hubAlive || p.closed) continue;
    const candidates = assess(a, sky, s.year, p.cargo).filter((b) => !taken.has(b.i));
    if (!candidates.length) {
      p.next = s.year + Gyr;
      continue;
    }
    const b = candidates[0];
    const cost = p.cargo === 'independent' ? 14 : 37;
    p.next = s.year + (cost * 1e6) / Math.max(0.1, a.m ** 2);
    p.sent = (p.sent || 0) + 1;
    p.closed = p.sent >= 1 + Math.floor(5 * a.ore);
    p.plan = { year: s.year, best: b.i, second: candidates[1]?.i ?? null };
    taken.add(b.i);
    r.settlers.push({
      i: b.i,
      parent: p.i,
      launched: s.year,
      arrival: b.arrival,
      next: b.arrival + cost * 1e6,
      cargo: p.cargo,
      generation: p.generation + 1,
    });
    inFlight++;
  }
  r.population = { active, lost, inFlight, represented: r.settlers.length };
  r.litFraction = clamp(occupied / Math.max(0.1, light));
  if (r.id === 7 && lost && active && !firstEvent(s, 'succession')) {
    const survivor = r.settlers.find(
      (p) =>
        !p.lost && p.arrival <= s.year && p.parent != null && r.settlers.find((b) => b.i === p.parent)?.lost,
    );
    if (survivor)
      recordEvent(
        s,
        'succession',
        'The launch site has gone dark',
        'A colony still operates at S' + survivor.i + '. Its parent stopped producing power.',
        'site:7:' + survivor.i,
        { region: 7, scale: 'galaxy', parent: firstEvent(s, 'copy')?.id },
      );
  }
}
function ancestry(r, site) {
  const lineage = [];
  let p = r.settlers?.find((p) => p.i === site);
  while (p && lineage.length <= r.settlers.length) {
    lineage.push(p);
    p = r.settlers.find((b) => b.i === p.parent);
  }
  return lineage;
}
module.exports = { disk, expand, ancestry, assess };
