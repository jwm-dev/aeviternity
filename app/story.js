// Coupled physical-era state for Aeviternity 3.0 (Nested Real-Scale Dioramas).
// One continuous energy / matter / atmosphere / scar ledger flows forward from
// CMB plasma -> star collapse -> accretion disk -> hydrothermal vents ->
// Great Oxidation & Snowball Earth -> Carboniferous & mass extinctions ->
// night-side energy grid -> orbital ring & interstellar dusk.
// Pure deterministic logic using keyed hashing (runs in both Node and browser).
if (typeof module !== 'undefined' && module.exports) {
  var { clamp, lerp, rand } = require('./kernel');
}

const ERA_ORDER = ['genesis', 'stars', 'disk', 'vents', 'oxygen', 'life', 'lights', 'apex'];

// Approximate physical tick boundaries for the 8 eras (0..100 natural arc).
const ERA_META = [
  { id: 'genesis', label: 'Genesis', tick: 0 },
  { id: 'stars',   label: 'Stars',   tick: 10 },
  { id: 'disk',    label: 'Disk',    tick: 22 },
  { id: 'vents',   label: 'Vents',   tick: 34 },
  { id: 'oxygen',  label: 'Oxygen',  tick: 46 },
  { id: 'life',    label: 'Life',    tick: 60 },
  { id: 'lights',  label: 'Lights',  tick: 76 },
  { id: 'apex',    label: 'Apex',    tick: 92 },
];

function createStory(seed = 814) {
  const starMass = Number((0.86 + rand(seed, 11, 2) * 0.28).toFixed(2)); // M_sun
  const orbitAu = Number((0.92 + rand(seed, 13, 3) * 0.16).toFixed(2));  // AU
  return {
    era: 'genesis',
    eraIdx: 0,
    ageLabel: '380 kyr',
    phaseLabel: 'Recombination',
    // Real conserved causal chain carried forward across all 8 eras:
    // 1. Genesis -> Stars
    ripples: 0.35,        // density perturbation amplitude
    collapse: 0.0,        // gravitational filament collapse 0..1
    heavyZ: 0.0,          // stellar C/O/Si/Fe enrichment 0..1
    snBurst: 0,           // remaining flash ticks from recent supernova
    snCount: 0,
    // 2. Stars -> Disk -> Planet
    starMass,
    orbitAu,
    diskAccretion: 0.0,   // dust -> planetesimals -> rocky cores 0..1
    cometFlux: 0.55,      // icy planetesimal delivery rate
    water: 0.08,          // ocean inventory 0..1 (inherited from comets!)
    coreHeat: 1.0,        // accretion + radiogenic heat 0..1
    // 3. Planet -> Vents -> Oxygen (coupled radiative + greenhouse energy balance!)
    ventFlux: 0.0,        // alkaline serpentinization plume flux 0..1
    protocells: 0.0,      // lipid-vesicle autocatalytic loops 0..1
    co2: 0.85,            // atmospheric CO2 (0..2.0, bar-scaled proxy)
    ch4: 0.55,            // early methane greenhouse haze 0..1
    o2: 0.0,              // free oxygen 0..1 (toxic to anaerobes!)
    ozone: 0.0,           // UV shield derived from O2
    albedo: 0.28,         // ice-albedo positive feedback
    iceFrac: 0.0,         // 0 = ice-free, 1 = Snowball Earth!
    surfaceT: 620,        // K (starts molten/hot -> cools to ~288 K!)
    snowballTicks: 0,
    snowballActive: false,
    oxidized: false,
    // 4. Oxygen -> Life & Extinction Scars
    photosynthRate: 1.0,
    biomass: 0.0,         // 0..1 living standing stock
    canopy: 0.0,          // land forest cover 0..1
    coal: 0.0,            // buried lignin carbon reserve 0..1 (spent in Lights!)
    coalPeak: 0.0,
    fauna: 0.0,           // complex animal complexity 0..1
    ashSky: 0.0,          // impact / flood basalt winter aerosol 0..1
    scars: [],            // [{ tick, kind, text }] real history of THIS world
    // 5. Life -> Lights -> Apex
    pop: 0.0,             // 0..1 global urban footprint
    powerTW: 0.0,         // real global energy throughput (TW proxy)
    solarShare: 0.12,     // 0..1 clean/orbital share vs buried coal
    gridLinked: true,     // continental grid connected vs fragmented
    ringBuilt: 0.0,       // orbital habitat ring 0..1
    broadcast: false,     // loud beacon vs quiet listening
    outcome: 'evolving',  // evolving | snowball | greenhouse | impact | overshoot | thriving
    eventLine: 'Electrons bind to protons. A 3,000 K fog snaps clear into dark space.',
    eventTick: 0,
  };
}

function addScar(st, tick, kind, text) {
  if (st.scars.some((s) => s.kind === kind && tick - s.tick < 6)) return;
  st.scars.push({ tick, kind, text });
  if (st.scars.length > 8) st.scars.shift();
}

function setLine(st, tick, text) {
  st.eventLine = text;
  st.eventTick = tick;
}

function eraFromTick(tick) {
  let idx = 0;
  for (let i = 0; i < ERA_META.length; i++) {
    if (tick >= ERA_META[i].tick) idx = i;
  }
  return idx;
}

// Compute physically coupled surface temperature with real ice-albedo + greenhouse feedback!
function calcSurfaceTemp(st, tick) {
  const starAge = clamp(tick / 100, 0, 1);
  // Faint young Sun paradox: star brightens ~30% over main-sequence life!
  const lum = (st.starMass ** 2.4) * (0.76 + 0.34 * starAge);
  const sFlux = lum / (st.orbitAu * st.orbitAu);
  // Base effective temperature (K) at given albedo (Earth ~ 255 K at albedo 0.3, sFlux 1.0)
  const Teff = 278 * Math.pow(Math.max(0.05, sFlux * (1 - st.albedo)), 0.25);
  // Greenhouse warming from CO2 + CH4 + faint steam feedback when very hot
  const gh = 16 * Math.log(1 + st.co2 * 6.5) + st.ch4 * 32 + (st.ashSky * -36);
  const steam = Teff + gh > 345 ? (Teff + gh - 345) * 0.45 : 0;
  return Number(clamp(Teff + gh + steam, 175, 920).toFixed(1));
}

function applyStoryCommand(state, cmd) {
  const st = state.story;
  if (!st || !cmd || !cmd.kind) return null;
  const t = state.tick;

  if (cmd.kind === 'ripples') {
    st.ripples = clamp(st.ripples + 0.25, 0.15, 1.0);
    setLine(st, t, 'Denser plasma ripples seed heavier dark-matter wells ahead of collapse.');
    return { applied: 'ripples' };
  }
  if (cmd.kind === 'supernova') {
    st.snBurst = 14;
    st.snCount += 1;
    st.heavyZ = clamp(st.heavyZ + 0.22, 0, 1);
    addScar(st, t, 'supernova', 'Nearby supernova enriched the nebula');
    setLine(st, t, 'A massive star explodes, spraying iron, silicon, and oxygen into the cloud.');
    return { applied: 'supernova' };
  }
  if (cmd.kind === 'comet') {
    st.cometFlux = clamp(st.cometFlux + 0.35, 0.1, 1.2);
    st.water = clamp(st.water + 0.22, 0.05, 1.0);
    setLine(st, t, 'Icy comets rain into the inner disk, deepening the young ocean.');
    return { applied: 'comet' };
  }
  if (cmd.kind === 'nudge_orbit') {
    const dir = Number(cmd.params?.dir) || 0;
    st.orbitAu = Number(clamp(st.orbitAu + dir * 0.16, 0.62, 1.48).toFixed(2));
    setLine(st, t, dir < 0
      ? `Orbit shifts inward to ${st.orbitAu} AU—brighter sunlight, closer to boiling.`
      : `Orbit shifts outward to ${st.orbitAu} AU—dimmer sunlight, closer to deep freeze.`);
    return { applied: 'nudge_orbit', orbitAu: st.orbitAu };
  }
  if (cmd.kind === 'vent_heat') {
    st.coreHeat = clamp(st.coreHeat + 0.25, 0.1, 1.15);
    st.ventFlux = clamp(st.ventFlux + 0.28, 0.1, 1.1);
    setLine(st, t, 'Fresh magma stokes the vents. Mineral plumes rise faster into cold water.');
    return { applied: 'vent_heat' };
  }
  if (cmd.kind === 'volcano') {
    st.co2 = clamp(st.co2 + 0.52, 0.05, 2.2);
    st.ashSky = clamp(st.ashSky + 0.38, 0, 0.9);
    if (st.snowballActive) {
      st.iceFrac = clamp(st.iceFrac - 0.35, 0, 1);
      addScar(st, t, 'thaw', 'Volcanic CO2 ended Snowball freeze');
      setLine(st, t, 'Volcanoes punch through mile-thick ice, flooding the sky with heat-trapping CO2.');
    } else {
      addScar(st, t, 'basalt', 'Flood basalts warmed air and dimmed sky');
      setLine(st, t, 'Flood basalts release ash and CO2—brief winter, then a hotter ocean.');
    }
    return { applied: 'volcano' };
  }
  if (cmd.kind === 'slow_o2') {
    st.photosynthRate = st.photosynthRate > 0.65 ? 0.35 : 1.0;
    setLine(st, t, st.photosynthRate < 0.65
      ? 'Cyanobacteria slow down. Less free oxygen leaks into the methane haze.'
      : 'Cyanobacteria surge again, pumping oxygen into sea and sky.');
    return { applied: 'slow_o2', photosynthRate: st.photosynthRate };
  }
  if (cmd.kind === 'asteroid') {
    st.ashSky = 0.92;
    st.biomass = clamp(st.biomass * 0.32, 0.02, 1);
    st.canopy = clamp(st.canopy * 0.28, 0, 1);
    st.fauna = clamp(st.fauna * 0.22, 0, 1);
    st.pop = clamp(st.pop * 0.4, 0, 1);
    st.surfaceT = Math.max(210, st.surfaceT - 28);
    if (st.eraIdx >= 5 && st.biomass < 0.25) st.outcome = 'impact';
    addScar(st, t, 'impact', `Asteroid winter at tick ${t}`);
    setLine(st, t, 'A 10-km rock hits. Dust blocks sunlight for years; big grazers die first.');
    return { applied: 'asteroid' };
  }
  if (cmd.kind === 'solar') {
    st.solarShare = clamp(st.solarShare + 0.38, 0, 1);
    setLine(st, t, st.solarShare > 0.7
      ? 'Solar and orbital arrays carry the grid. Buried coal stays in the ground.'
      : 'Clean arrays take more load off the coal seams.');
    return { applied: 'solar' };
  }
  if (cmd.kind === 'burn_coal') {
    if (st.coal > 0.05) {
      const spend = Math.min(st.coal, 0.28);
      st.coal = clamp(st.coal - spend, 0, 1);
      st.co2 = clamp(st.co2 + spend * 1.45, 0, 2.2);
      st.solarShare = clamp(st.solarShare - 0.3, 0, 1);
      st.powerTW = clamp(st.powerTW + 0.28, 0, 1.5);
      addScar(st, t, 'carbon', 'Coal surge spiked atmospheric CO2');
      setLine(st, t, 'Deep Carboniferous coal burns fast—brighter cities, thicker greenhouse sky.');
    } else {
      setLine(st, t, 'The old coal seams are nearly empty. Cities must look up to the Sun.');
    }
    return { applied: 'burn_coal' };
  }
  if (cmd.kind === 'barrier') {
    st.gridLinked = !state.focal.grid.barrierOpen;
    return null; // let kernel toggle focal.grid.barrierOpen too
  }
  if (cmd.kind === 'broadcast') {
    st.broadcast = !st.broadcast;
    setLine(st, t, st.broadcast
      ? 'The orbital ring beacons loudly across the galaxy—easy to find, impossible to hide.'
      : 'The system goes radio-quiet, listening into the ancient dark.');
    return { applied: 'broadcast', broadcast: st.broadcast };
  }
  return null;
}

function stepStory(state) {
  if (!state.story) state.story = createStory(state.seed);
  const st = state.story;
  const t = state.tick;
  const prevEra = st.eraIdx;
  st.eraIdx = eraFromTick(t);
  st.era = ERA_ORDER[st.eraIdx];
  if (st.snBurst > 0) st.snBurst -= 1;
  st.ashSky = clamp(st.ashSky * 0.86, 0, 1);

  // Real physical causal progression chained end-to-end across all 8 eras!
  if (st.eraIdx === 0) {
    // 1. Genesis (0..9): 380 kyr -> 50 Myr cooling plasma
    const u = t / 10;
    st.surfaceT = Math.round(lerp(3050, 90, u));
    st.ripples = clamp(st.ripples + 0.025, 0.2, 0.9);
    st.ageLabel = `${Math.round(lerp(380, 12000, u)).toLocaleString()} kyr`;
    st.phaseLabel = u < 0.4 ? 'Recombination' : 'Dark Ages';
    if (t <= 1) setLine(st, t, 'Electrons bind to protons. A 3,000 K fog snaps clear into dark space.');
    else if (t === 5) setLine(st, t, 'No stars exist yet. Gravity quietly pulls faint ripples denser.');
  } else if (st.eraIdx === 1) {
    // 2. Stars (10..21): 100 Myr -> 1.6 Gyr filament collapse & supernovae
    const u = (t - 10) / 12;
    st.collapse = clamp(st.collapse + 0.095 * (0.7 + st.ripples * 0.6), 0, 1);
    const snProb = 0.24 * state.params.snHazard * (0.5 + st.collapse);
    if (rand(state.seed, t, 51) < snProb) {
      st.snBurst = 6;
      st.snCount += 1;
      st.heavyZ = clamp(st.heavyZ + 0.095 * state.params.zYield, 0, 1);
    }
    st.heavyZ = clamp(st.heavyZ + 0.052 * state.params.zYield * st.collapse, 0, 1);
    st.ageLabel = `${(0.1 + u * 1.4).toFixed(2)} Gyr`;
    st.phaseLabel = st.snCount > 0 ? 'Supernovae' : 'First Stars';
    if (prevEra !== 1) setLine(st, t, 'First massive stars ignite, burn out in millions of years, and seed iron.');
  } else if (st.eraIdx === 2) {
    // 3. Accretion Disk (22..33): ~4.5 Gyr ago forming star & rocky planets
    const u = (t - 22) / 12;
    st.diskAccretion = clamp(st.diskAccretion + 0.09 * (0.55 + st.heavyZ * 0.8), 0, 1);
    st.water = clamp(st.water + 0.055 * st.cometFlux * (st.orbitAu > 0.78 ? 1.0 : 0.35), 0, 1);
    st.coreHeat = clamp(0.85 + st.heavyZ * 0.2, 0.5, 1.0);
    st.surfaceT = Math.round(lerp(1850, 420, u));
    st.ageLabel = '4.5 Gyr ago';
    st.phaseLabel = 'Accretion Disk';
    if (prevEra !== 2) setLine(st, t, 'Heavy dust flattens into a disk. Rocky cores accrete while comets bring ice.');
  } else if (st.eraIdx === 3) {
    // 4. Hydrothermal Vents (34..45): 4.0 -> 3.4 Gyr ago
    const u = (t - 34) / 12;
    st.coreHeat = clamp(st.coreHeat * 0.992, 0.35, 1.0);
    st.ventFlux = clamp(st.coreHeat * st.water * 1.15, 0.1, 1.0);
    const rafBoost = state.wells[state.focal.wellId]?.rafClosed ? 0.095 : 0.06;
    st.protocells = clamp(st.protocells + (st.ventFlux > 0.28 ? rafBoost : -0.02), 0, 1);
    st.surfaceT = Number(lerp(365, 316, u).toFixed(1));
    st.ageLabel = `${(4.0 - u * 0.6).toFixed(2)} Gyr ago`;
    st.phaseLabel = st.protocells > 0.4 ? 'Protocells' : 'Alkaline Vents';
    if (prevEra !== 3) setLine(st, t, 'Steam condenses into black oceans. Hot alkaline plumes meet cold acid sea.');
  } else if (st.eraIdx === 4) {
    // 5. Oxygen & Snowball Earth (46..59): 2.6 -> 0.6 Gyr ago
    const u = (t - 46) / 14;
    const pGain = st.water > 0.2 ? 0.055 * st.photosynthRate : 0;
    st.o2 = clamp(st.o2 + pGain * (1 - st.o2 * 0.35), 0, 1);
    st.ozone = clamp(st.o2 * 1.25, 0, 1);
    // O2 oxidizes CH4 -> strips methane greenhouse!
    st.ch4 = clamp(st.ch4 - st.o2 * 0.09, 0.02, 1);
    st.co2 = clamp(st.co2 - pGain * 0.42 + 0.014 * st.coreHeat, 0.04, 2.2);
    if (st.o2 > 0.32 && !st.oxidized) {
      st.oxidized = true;
      addScar(st, t, 'goe', 'Great Oxidation poisoned anaerobes');
      setLine(st, t, 'Oxygen rises—toxic to old life. It strips methane and turns the haze blue.');
    }
    st.albedo = Number(lerp(0.27, 0.72, st.iceFrac).toFixed(3));
    st.surfaceT = calcSurfaceTemp(st, t);
    // Real ice-albedo feedback!
    if (st.surfaceT < 268 && st.water > 0.15) {
      st.iceFrac = clamp(st.iceFrac + 0.13, 0, 1);
    } else if (st.surfaceT > 282) {
      st.iceFrac = clamp(st.iceFrac - 0.15, 0, 1);
    }
    if (st.iceFrac > 0.72) {
      st.snowballActive = true;
      st.snowballTicks += 1;
      if (st.snowballTicks === 1) {
        addScar(st, t, 'snowball', 'Global Snowball glaciation');
        setLine(st, t, 'Ice reflects sunlight and locks the planet white—until volcanic CO2 builds.');
      }
      // Natural slow volcanic CO2 accumulation beneath the ice eventually thaws it!
      st.co2 = clamp(st.co2 + 0.055 * st.coreHeat, 0.04, 2.2);
    } else if (st.snowballActive && st.iceFrac < 0.35) {
      st.snowballActive = false;
      setLine(st, t, 'Volcanic CO2 finally melts the ice. Open sea floods with nutrients and oxygen.');
    }
    st.outcome = st.iceFrac > 0.9 ? 'snowball' : st.surfaceT > 365 ? 'greenhouse' : 'evolving';
    st.ageLabel = `${(2.6 - u * 2.0).toFixed(2)} Gyr ago`;
    st.phaseLabel = st.snowballActive ? 'Snowball Earth' : st.oxidized ? 'Great Oxidation' : 'Stromatolites';
    if (prevEra !== 4) setLine(st, t, 'Stromatolite mats harvest sunlight and vent oxygen into the ancient sea.');
  } else if (st.eraIdx === 5) {
    // 6. Living Biosphere, Coal Forests & Mass Extinctions (60..75): 480 Myr -> 1 Myr ago
    const u = (t - 60) / 16;
    st.surfaceT = calcSurfaceTemp(st, t);
    st.albedo = Number(lerp(0.28, 0.68, st.iceFrac).toFixed(3));
    if (st.surfaceT < 264) st.iceFrac = clamp(st.iceFrac + 0.08, 0, 1);
    else if (st.surfaceT > 276) st.iceFrac = clamp(st.iceFrac - 0.14, 0, 1);
    const liveOk = st.water > 0.18 && st.o2 > 0.18 && st.surfaceT > 248 && st.surfaceT < 350 && st.ashSky < 0.65;
    if (liveOk) {
      st.biomass = clamp(st.biomass + 0.085, 0, 1);
      st.canopy = clamp(st.canopy + 0.075, 0, 1);
      // Carboniferous lignin burial -> real coal stock spent in Lights!
      if (u > 0.15 && u < 0.72) {
        st.coal = clamp(st.coal + st.canopy * 0.068, 0, 1);
        st.coalPeak = Math.max(st.coalPeak, st.coal);
      }
      st.fauna = clamp(st.fauna + (st.ozone > 0.4 ? 0.078 : 0.02), 0, 1);
    } else {
      st.biomass = clamp(st.biomass - 0.06, 0.02, 1);
      st.fauna = clamp(st.fauna - 0.07, 0.01, 1);
    }
    st.co2 = clamp(st.co2 - st.canopy * 0.022 + 0.008 * st.coreHeat, 0.06, 2.2);
    st.o2 = clamp(st.o2 + st.canopy * 0.012, 0.05, 1);
    if (st.surfaceT > 365) st.outcome = 'greenhouse';
    else if (st.iceFrac > 0.9) st.outcome = 'snowball';
    else if (st.outcome === 'impact' && st.biomass > 0.45) st.outcome = 'evolving';
    st.ageLabel = `${Math.max(1, Math.round(lerp(480, 1, u)))} Myr ago`;
    st.phaseLabel = st.ashSky > 0.35 ? 'Impact Winter' : u > 0.2 && u < 0.65 ? 'Carboniferous' : 'Biosphere';
    if (prevEra !== 5) setLine(st, t, 'Shielded by ozone, forests spread inland—burying unrotted wood as black coal.');
  } else if (st.eraIdx === 6) {
    // 7. Night-Side Lights & Energy Grid (76..91): 1000 CE -> 2100 CE
    const u = (t - 76) / 16;
    const fuel = st.coal * (1 - st.solarShare) + st.solarShare * 0.9;
    const linked = state.focal.grid.barrierOpen && st.gridLinked;
    const cap = linked ? 1.0 : 0.56;
    if (st.biomass > 0.16 && st.surfaceT < 358 && st.iceFrac < 0.85) {
      st.pop = clamp(st.pop + (0.075 * fuel * cap - (st.surfaceT > 312 ? 0.04 : 0)), 0.05, cap);
      const coalBurn = Math.min(st.coal, 0.048 * (1 - st.solarShare) * st.pop);
      st.coal = clamp(st.coal - coalBurn, 0, 1);
      st.co2 = clamp(st.co2 + coalBurn * 2.1 - st.canopy * 0.012, 0.08, 2.2);
      st.powerTW = Number(clamp(st.pop * (0.45 + 0.85 * fuel), 0, 1.4).toFixed(2));
    } else {
      st.pop = clamp(st.pop - 0.05, 0.02, 1);
      st.outcome = st.surfaceT >= 358 ? 'greenhouse' : 'overshoot';
    }
    st.albedo = Number(lerp(0.28, 0.68, st.iceFrac).toFixed(3));
    st.surfaceT = calcSurfaceTemp(st, t);
    st.ageLabel = `${Math.round(lerp(1400, 2100, u))} CE`;
    st.phaseLabel = st.surfaceT > 304 ? 'Carbon Heat' : st.solarShare > 0.62 ? 'Solar Grid' : 'City Lights';
    if (prevEra !== 6) setLine(st, t, 'Buried coal powers the first global grid. Smoke traps heat across the night side.');
  } else {
    // 8. Apex / Orbital Ring & Deep Time (92+): 2120 CE -> 2900 CE (capped reasonably, never 707 Gyr!)
    const extra = Math.min(180, t - 92);
    st.surfaceT = calcSurfaceTemp(st, 92 + extra * 0.08);
    if (st.pop > 0.4 && st.surfaceT < 345 && st.iceFrac < 0.82 && st.ashSky < 0.5) {
      st.ringBuilt = clamp(st.ringBuilt + 0.065 * (st.gridLinked ? 1.0 : 0.45), 0, 1);
      st.outcome = st.ringBuilt > 0.35 ? 'thriving' : 'evolving';
    } else if (st.outcome === 'evolving') {
      st.outcome = st.surfaceT >= 345 ? 'greenhouse' : st.iceFrac >= 0.82 ? 'snowball' : 'overshoot';
    }
    const yearCe = 2120 + extra * 12;
    st.ageLabel = yearCe < 4000 ? `${yearCe} CE` : `${(yearCe / 1000).toFixed(1)} kyr CE`;
    st.phaseLabel = st.outcome === 'thriving' ? 'Orbital Ring' : st.outcome === 'snowball' ? 'Frozen World' : st.outcome === 'greenhouse' ? 'Boiled Sky' : 'Silent Dusk';
    if (prevEra !== 7) {
      setLine(st, t, st.outcome === 'overshoot'
        ? 'Fragmented grids dimmed before reaching orbit. Only scattered beacons remain.'
        : 'Light leaves the surface for an orbital ring. Ships cross years of silent dark.');
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ERA_ORDER, ERA_META, createStory, applyStoryCommand, stepStory, calcSurfaceTemp, eraFromTick };
}
