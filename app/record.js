// Universal observer / perspective filter for Aeviternity 5.

const { Gyr } = require('./core');
const { lineOfSightBlocked, terrain } = require('./biosphere');

function filterRecord(s) {
  const opaque = s.cosmos.Tcmb > 3000;
  const traces = {};
  if (!opaque) {
    for (const m of s.traces || []) {
      if (m.arrival <= s.year) traces[m.site] = m;
    }
    for (const tr of s.transmissions || []) {
      if (tr.to !== 7) continue;
      if (tr.delivered && tr.arriveAt <= s.year) {
        traces['r' + tr.from] = {
          site: tr.from,
          sent: tr.emittedAt,
          arrival: tr.arriveAt,
          isRegion: true,
        };
      }
    }
  }
  const fossils = [];
  for (const w of Object.values(s.worlds || {})) {
    for (const f of w.fossils || []) {
      if (f.year <= s.year) fossils.push({ ...f, worldId: w.sysId });
    }
  }
  return {
    observer: 'finite',
    label: opaque ? 'Opaque plasma boundary' : 'Received evidence',
    year: s.year,
    tick: s.tick,
    opaque,
    signals: Object.values(traces),
    fossils,
  };
}

// Compute strict observer-scoped view for any subject:
// null / 'aevum' | { kind:'finite' } | { kind:'animal', worldId, id }
//                 | { kind:'machine', worldId, id } | { kind:'region', id }
function observeFrom(s, observer = null) {
  if (!observer || observer === 'aevum' || observer.kind === 'aevum') {
    return { mode: 'aevum', label: null, opaque: false, year: s.year, tick: s.tick };
  }
  if (observer.kind === 'finite') {
    return { mode: 'finite', ...filterRecord(s) };
  }
  if (observer.kind === 'animal') {
    const w = s.worlds?.[observer.worldId];
    const a = w?.animals?.find((x) => x.id === observer.id);
    if (!a || !w) {
      return { mode: 'aevum', label: null, lost: true, year: s.year, tick: s.tick };
    }
    const m = terrain(s.seed, w.sysId);
    const visiblePredators = [];
    for (const pr of w.predators || []) {
      const d = Math.hypot(pr.x - a.x, pr.y - a.y);
      const blocked = !w.flags?.clearSightline && lineOfSightBlocked(m, a.x, a.y, pr.x, pr.y);
      if (d <= a.senseRange && !blocked) {
        visiblePredators.push({ id: pr.id, x: pr.x, y: pr.y });
      }
    }
    const visibleAnimals = (w.animals || [])
      .filter((b) => b.id !== a.id && Math.hypot(b.x - a.x, b.y - a.y) <= a.senseRange)
      .map((b) => ({ id: b.id, x: b.x, y: b.y }));
    const remembered = (a.memory || []).map((mem) => ({
      kind: mem.kind,
      x: mem.x,
      y: mem.y,
      confidence: mem.confidence,
      ageSec: Math.max(0, Math.round(w.localSec - mem.detectedAtSec)),
    }));
    const lastAge = remembered.length ? remembered[0].ageSec : null;
    return {
      mode: 'animal',
      label: lastAge !== null ? 'Last detected ' + lastAge + ' s ago' : 'Observed from grazer ' + a.id,
      worldId: w.sysId,
      animalId: a.id,
      x: a.x,
      y: a.y,
      senseRange: a.senseRange,
      visiblePredators,
      visibleAnimals,
      remembered,
      forecast: a.forecast
        ? Object.fromEntries(
            Object.entries(a.forecast).filter(([key]) => !['predatorActuallyThere', 'wrong'].includes(key)),
          )
        : null,
      year: s.year,
      tick: s.tick,
      offsetSec: w.localSec,
    };
  }
  if (observer.kind === 'machine') {
    const w = s.worlds?.[observer.worldId];
    const d = w?.machines?.find((x) => x.id === observer.id);
    if (!d || !w) return { mode: 'aevum', label: null, lost: true, year: s.year, tick: s.tick };
    return {
      mode: 'machine',
      label: 'Observed from ' + d.name,
      worldId: w.sysId,
      machineId: d.id,
      x: d.x,
      y: d.y,
      senseRange: 14,
      online: d.online,
      health: d.health,
      wear: d.wear,
      sensorTrust: { ...d.sensorTrust },
      n: d.n,
      meanError: d.n ? d.error / d.n : 0,
      naiveError: d.n ? d.naive / d.n : 0,
      forecast: d.forecast || null,
      memory: (d.memory || []).slice(-6),
      year: s.year,
      tick: s.tick,
    };
  }
  if (observer.kind === 'region') {
    const r = s.regions?.[observer.id];
    if (!r) return { mode: 'aevum', label: null, lost: true, year: s.year, tick: s.tick };
    const opaque = s.cosmos.Tcmb > 3000;
    const regionViews = {};
    const visibleIds = [];
    const hiddenIds = [];
    const gaps = [];
    for (const target of s.regions) {
      if (target.id === r.id) {
        regionViews[target.id] = {
          id: target.id,
          name: target.name,
          visible: true,
          self: true,
          obsYear: s.year,
          ageGyr: 0,
          mass: target.mass,
          inferredMass: target.mass,
          coverage: target.coverage,
          irExcess: target.irExcess,
          activity: target.activity,
          forecast: target.forecast,
        };
        visibleIds.push(target.id);
        continue;
      }
      const obs = !opaque && r.observations[target.id];
      if (obs) {
        regionViews[target.id] = {
          id: target.id,
          name: target.name,
          visible: true,
          self: false,
          obsYear: obs.emittedYear,
          receivedYear: obs.receivedYear,
          ageGyr: Math.max(0, (s.year - obs.emittedYear) / Gyr),
          inferredMass: obs.inferredMass,
          coverage: obs.coverage,
          irExcess: obs.irExcess,
          activity: obs.activity,

          forecast: obs.forecast || null,
        };
        visibleIds.push(target.id);
      } else {
        regionViews[target.id] = {
          id: target.id,
          name: target.name,
          visible: false,
          self: false,
          obsYear: null,
          ageGyr: null,
          inferredMass: null,
        };
        hiddenIds.push(target.id);
        gaps.push([Math.max(0, s.year - 2 * Gyr), s.year]);
      }
    }
    return {
      mode: 'region',
      label: 'Observed from ' + r.name,
      regionId: r.id,
      opaque,
      earliestLayer: 'last_scattering',
      visibleIds,
      hiddenIds,
      regionViews,
      knowledgeGaps: gaps,
      year: s.year,
      tick: s.tick,
    };
  }
  return { mode: 'aevum', label: null, opaque: false, year: s.year, tick: s.tick };
}

function tape(s, log, owner, paused, parent) {
  return {
    schema: s.schema,
    seed: s.seed,
    options: s.initialOptions || s.options,
    year: s.year,
    tick: s.tick,
    log,
    owner,
    paused,
    parent,
    events: s.events,
    ended: s.ended,
  };
}

module.exports = { filterRecord, observeFrom, tape };
