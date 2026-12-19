// Equation-Free multiscale clock (Kevrekidis & Gear).
// Advances the focal well at micro resolution while stepping background wells via
// Coarse Projective Integration, validating drift against an overlapping micro burst.
if (typeof module !== 'undefined' && module.exports) {
  var {
    sampleCosmos,
    stepFocalMicro,
    stepWellCoarse,
    stepInterstellar,
    nextDtYears,
    applyCommand,
    refreshSummary,
    summarize,
  } = require('./kernel');
  var { createStory, applyStoryCommand, stepStory } = require('./story');
}

function cloneShallowWell(w) {
  return {
    ...w,
    rafReactions: w.rafReactions.slice(),
    rafSpecies: w.rafSpecies.slice(),
    speciesConc: w.speciesConc.slice(),
  };
}

// Advance state by one logical tick using adaptive cosmic dt + Equation-Free validation.
function stepSystem(state, commands = []) {
  if (!state.story) state.story = createStory(state.seed);
  for (const cmd of commands) {
    const handled = applyStoryCommand(state, cmd);
    if (!handled) applyCommand(state, cmd);
  }

  state.tick += 1;
  state.dtYears = nextDtYears(state);
  state.tYears += state.dtYears;

  const c = sampleCosmos(state.tYears, state.params.expansionScale);
  state.cosmos = { ...state.cosmos, ...c };

  // Update physical background properties (metallicity, flux, temp, SN) for ALL wells,
  // and coarse dynamics for non-focal wells.
  const strideMult = state.focal.driftErr > 0.08 ? 1 : state.tick % 4 === 0 ? 1.15 : 0.95;
  for (const w of state.wells) {
    stepWellCoarse(state, w, strideMult);
  }

  // Run full spatial micro dynamics inside the active focal well.
  stepFocalMicro(state, 1);

  // Periodically run a short overlapping micro vs coarse comparison to measure driftErr.
  if (state.tick % 16 === 0 && state.wells[state.focal.wellId]?.hasSolvent) {
    const fw = state.wells[state.focal.wellId];
    const probe = cloneShallowWell(fw);
    const savedId = state.focal.wellId;
    const savedPop = fw.pop;
    const savedTier = fw.tier;
    const savedKnow = fw.knowledge;
    // Temporarily run coarse formula on a copy of the focal well.
    state.focal.wellId = -1; // so stepWellCoarse applies its coarse branch to probe
    const savedTick = state.tick;
    const savedEvents = state.events.length;
    const savedArchive = state.archiveMarks.length;
    const savedSN = state.activity.supernovaeTotal;
    const savedExt = state.activity.extinctions;
    stepWellCoarse(state, probe, 1);
    state.focal.wellId = savedId;
    state.tick = savedTick;
    state.events.length = savedEvents;
    state.archiveMarks.length = savedArchive;
    state.activity.supernovaeTotal = savedSN;
    state.activity.extinctions = savedExt;
    const dPop = Math.abs((probe.pop - savedPop) / Math.max(20, savedPop));
    const dTier = Math.abs(probe.tier - savedTier) / 6;
    const dKnow = Math.abs(probe.knowledge - savedKnow) / 10;
    state.focal.driftErr = Number(Math.min(1, dPop * 0.45 + dTier * 0.35 + dKnow * 0.2).toFixed(4));
    state.focal.driftCheckedAt = state.tick;
  }

  // Advance light-cone delayed interstellar flights and percolation propagation.
  stepInterstellar(state);

  // Advance coupled physical-era story ledger (Genesis -> Stars -> Disk -> Vents -> Oxygen -> Life -> Lights -> Apex).
  stepStory(state);

  refreshSummary(state);
  return summarize(state);
}

// Fast-forward helper used for interactive jump-to-regime demos or headless batch studies.
function runTicks(state, count) {
  let frame = summarize(state);
  for (let i = 0; i < count; i++) frame = stepSystem(state);
  return frame;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { stepSystem, runTicks };
