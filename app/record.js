// Universal Aevum observational filter across all cosmic, biological, cultural,
// and interstellar scales (recombination fog, light-cone horizon, Signor-Lipps
// taphonomic bias, cultural memory fade, and technosignature attenuation).
if (typeof module !== 'undefined' && module.exports) {
  var { clamp, rand } = require('./kernel');
}

// Filter a live state into what a finite observer can actually detect right now.
function filterRecord(state, observerWellId = state.focal.wellId) {
  const obs = state.wells[observerWellId] || state.wells[0];
  const opaqueCmb = state.cosmos.Tcmb > 3000;
  // Observable horizon grows with cosmic age (scaled to the 16 kpc annulus metric).
  const horizonKpc = opaqueCmb ? 0 : clamp(Math.log10(1 + state.tYears / 3e5) * 4.2, 1.5, 42);

  const visibleWells = state.wells.map((w) => {
    const dist = Math.hypot(w.x - obs.x, w.y - obs.y);
    const inHorizon = !opaqueCmb && dist <= horizonKpc;
    if (!inHorizon) {
      return {
        id: w.id,
        observable: false,
        reason: opaqueCmb ? 'cmb_fog' : 'horizon',
        rKpc: w.rKpc,
        x: w.x,
        y: w.y,
      };
    }
    // Technosignature attenuation (inverse-square) + active lifetime window.
    const signalStrength =
      w.tier >= 5 ? (w.policy === 'loud' ? 1.8 : 0.7) / Math.max(0.4, dist * dist * 0.08) : 0;
    const detectedLive = w.id === obs.id || signalStrength >= 0.42;
    const fossilTrace = state.archiveMarks.some((m) => m.wellId === w.id && m.preserved);
    const culturalFaded = w.tier >= 5 && w.Neff < state.activity.Nc && !detectedLive;

    // Signor-Lipps: report last preserved mark rather than true current state when distant.
    const lastPreserved = state.archiveMarks
      .slice()
      .reverse()
      .find((m) => m.wellId === w.id && m.preserved);

    return {
      id: w.id,
      observable: true,
      distKpc: Number(dist.toFixed(2)),
      rKpc: w.rKpc,
      x: w.x,
      y: w.y,
      detectedLive,
      fossilTrace,
      culturalFaded,
      signalStrength: Number(Math.min(1, signalStrength).toFixed(2)),
      apparentTier: detectedLive ? w.tier : fossilTrace ? Math.min(3, w.tier) : 0,
      lastSeenTick: detectedLive ? state.tick : lastPreserved ? lastPreserved.tick : null,
      apparentStatus: detectedLive
        ? w.owner !== null
          ? 'active'
          : w.tier >= 1
            ? 'living'
            : 'bare'
        : fossilTrace
          ? 'trace_only'
          : 'silent',
    };
  });

  const preservedMarks = state.archiveMarks.filter((m) => m.preserved);
  const droppedMarks = state.archiveMarks.length - preservedMarks.length;

  // Build Signor-Lipps gap summary per transition/extinction event.
  const trueExtinctions = state.wells.filter((w) => w.extinctAt >= 0).length;
  const visibleExtinctions = state.wells.filter(
    (w) => w.extinctAt >= 0 && state.archiveMarks.some((m) => m.wellId === w.id && m.kind === 'sterilized' && m.preserved),
  ).length;
  const silentAlive = state.wells.filter(
    (w) => w.tier >= 2 && w.id !== obs.id && !visibleWells[w.id].detectedLive,
  ).length;

  // Deterministic sample quiz ("Place Your Bets!") for Nicky Case reveal loop.
  const candidates = state.wells.filter((w) => w.id !== obs.id && (w.tier >= 2 || w.extinctAt >= 0));
  const quizWell = candidates.length
    ? candidates[Math.floor(rand(state.seed, state.tick >> 4, 881) * candidates.length)]
    : null;

  return {
    tick: state.tick,
    opaqueCmb,
    horizonKpc: Number(horizonKpc.toFixed(2)),
    observerWellId: obs.id,
    visibleWells,
    preservedCount: preservedMarks.length,
    droppedCount: droppedMarks,
    preservedMarks: preservedMarks.slice(-40),
    trueExtinctions,
    visibleExtinctions,
    silentAlive,
    quiz: quizWell
      ? {
          wellId: quizWell.id,
          distKpc: Number(Math.hypot(quizWell.x - obs.x, quizWell.y - obs.y).toFixed(2)),
          fossilTrace: visibleWells[quizWell.id].fossilTrace,
          signalStrength: visibleWells[quizWell.id].signalStrength,
          trueAnswer: quizWell.tier >= 5 ? 'active' : quizWell.tier >= 2 ? 'living' : 'extinct',
        }
      : null,
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { filterRecord };
