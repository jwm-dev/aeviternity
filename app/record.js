// The observable channel contains only received evidence. It never includes a
// destination's current truth or the right answer to an observation.
function filterRecord(s) {
  const horizon = s.cosmos.Tcmb > 3000;
  const traces = {};
  if (!horizon)
    for (const m of s.traces) {
      if (m.arrival <= s.year) traces[m.site] = m;
    }
  const evidence = (s.world?.fossils || []).filter((f) => f.year < s.year);
  return {
    year: s.year,
    tick: s.tick,
    opaque: horizon,
    signals: Object.values(traces),
    fossils: evidence,
  };
}
function tape(s, log, owner, paused, parent) {
  return {
    schema: s.schema,
    seed: s.seed,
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
module.exports = { filterRecord, tape };
