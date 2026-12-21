const {
  photonArrivalTime,
  Gyr,
  clamp,
  rand,
  roundTripAnalysis,
  recordEvent,
  firstEvent,
  onceEvent,
} = require('./core');

const { expand } = require('./galaxy');
const SHIP_SPEED = 0.01; // ly/yr local interstellar speed for visual clarity within Gyr span
const LOCAL_LAUNCH_COST = 18;

// Build collector orbital band around a star cloud, strictly conserving radiant flux:
// intercepted = usable + stored + wasteHeat (IR shift).
function updateCollectorBand(s, cloud, dtYr) {
  if (!cloud?.sun || cloud.collectorCoverage <= 0) return;
  const lum = cloud.sun.mass ** 3.45;
  const intercepted = lum * cloud.collectorCoverage;
  const work = intercepted * 0.62;
  const wasteHeat = intercepted - work;
  const dtNorm = Math.min(20, dtYr / 50);
  cloud.irExcess = clamp(cloud.collectorCoverage * 0.92 + (cloud.retiredMass || 0) * 0.05);
  s.collectorLedger.intercepted += intercepted * dtNorm;
  s.collectorLedger.work += work * dtNorm;
  s.collectorLedger.wasteHeat += wasteHeat * dtNorm;
}

// Compute observed spectrum from a distant vantage point (includes dust confound!).
function observedSpectrum(cloud, dustBias = 0) {
  const atten = cloud ? clamp(cloud.collectorCoverage, 0, 0.92) : 0;
  const irFromCollectors = cloud ? cloud.irExcess : 0;
  const irFromDust = clamp(dustBias, 0, 0.6);
  return {
    opticalFlux: clamp(1 - atten * 0.85 - irFromDust * 0.35),
    infraredFlux: clamp(irFromCollectors + irFromDust * 0.75, 0, 1.4),
    ambiguousWithDust: irFromDust > 0.12 && irFromCollectors < 0.35,
  };
}

function stepLocalInterstellar(s, originWorld) {
  if (!originWorld?.stations?.length) return;
  const originSite = originWorld.sysId;
  if (!s.nodes.length) {
    const homeCloud = s.clouds[originSite];
    if (!homeCloud?.sun) return;
    homeCloud.collectorCoverage = 0.06;
    homeCloud.collectorMass = 1.0;
    s.nodes.push({
      site: originSite,
      from: null,
      born: s.year,
      energy: 24,
      ore: 5,
      cover: 0.82,
      alive: true,
      autonomous: !s.options.centralized,
      sent: [],
      received: 0,
      service: 0,
      weights: originWorld.machines[0]?.weights?.slice() || [0.1, 0.2, -0.1, 0],
      anchor: firstEvent(s, 'orbit')?.id,
    });
    onceEvent(
      s,
      'collector',
      'Collectors attenuate the host star',
      'Partial orbital bands shift optical flux into diffuse long-wavelength heat.',
      'n' + originSite,
      { parent: firstEvent(s, 'orbit')?.id, scale: 'interstellar' },
    );
  }

  for (const n of s.nodes) {
    if (!n.alive) continue;
    const cl = s.clouds[n.site];
    if (!cl?.sun || cl.sun.end <= s.year) {
      n.alive = false;
      continue;
    }
    const dtNorm = Math.min(4, s.dt / 25);
    const gain = dtNorm * (cl.sun.mass ** 2 * 3.8 * n.cover);
    n.energy += gain;
    s.ledger.work += gain;
    const burn = Math.min(n.energy, dtNorm * 0.8);
    n.energy -= burn;
    s.ledger.spent += burn;
    cl.collectorCoverage = clamp(cl.collectorCoverage + dtNorm * 0.012 * (n.energy > 6 ? 1 : 0), 0, 0.78);
    updateCollectorBand(s, cl, s.dt);

    // Opportunistic launch to nearby enriched star if not held.
    if (n.energy >= LOCAL_LAUNCH_COST + 4 && n.ore > 0 && !s.flags.hold) {
      const target = s.clouds
        .filter(
          (b) =>
            b.i !== n.site &&
            b.sun &&
            b.sun.end > s.year &&
            b.rocks >= 0.11 &&
            !s.nodes.some((x) => x.site === b.i) &&
            !s.flights.some((f) => f.to === b.i) &&
            !n.sent.includes(b.i),
        )
        .sort((a, b) => Math.hypot(a.x - cl.x, a.y - cl.y) - Math.hypot(b.x - cl.x, b.y - cl.y))[0];
      if (target) {
        const d = Math.hypot(target.x - cl.x, target.y - cl.y);
        n.energy -= LOCAL_LAUNCH_COST;
        n.ore -= 1;
        s.ledger.spent += LOCAL_LAUNCH_COST;
        n.sent.push(target.i);
        s.flights.push({
          from: n.site,
          to: target.i,
          depart: s.year,
          due: s.year + d / SHIP_SPEED,
          ore: 1,
          weights: n.weights.slice(),
        });
      }
    }
  }

  // Deliver local interstellar flights (persist even if origin died!).
  const remaining = [];
  for (const f of s.flights) {
    if (f.due <= s.year + 1e-4) {
      const cl = s.clouds[f.to];
      if (cl?.sun && cl.sun.end > s.year && rand(s.seed, f.from, f.to, Math.floor(f.depart)) >= 0.1) {
        const existing = s.nodes.find((x) => x.site === f.to);
        if (existing) {
          existing.ore += f.ore;
          existing.alive = true;
        } else {
          s.nodes.push({
            site: f.to,
            from: f.from,
            born: s.year,
            energy: 14,
            ore: f.ore + 1,
            cover: 0.72,
            alive: true,
            autonomous: !s.options.centralized,
            sent: [],
            received: 0,
            service: 0,
            weights: f.weights.slice(),
          });
          cl.collectorCoverage = 0.08;
        }
        s.deliveries.push({ from: f.from, to: f.to, year: s.year });
      } else {
        s.losses++;
        s.ledger.lost += f.ore;
      }
    } else {
      remaining.push(f);
    }
  }
  s.flights = remaining;
}

function recordRegionObservation(receiver, senderRegion, obsYear, fieldSnapshot) {
  const err = (rand(receiver.id, senderRegion.id, Math.floor(obsYear / 1e8)) - 0.5) * 0.28;
  receiver.observations[senderRegion.id] = {
    sourceId: senderRegion.id,
    sourceName: senderRegion.name,
    emittedYear: obsYear,
    receivedYear: fieldSnapshot.year,
    mass: senderRegion.mass,
    inferredMass: Math.max(0.2, senderRegion.mass * (1 + err)),
    coverage: senderRegion.coverage,
    irExcess: senderRegion.irExcess,
    activity: senderRegion.activity,
    plannerMode: senderRegion.plannerMode,
    forecast: structuredClone(senderRegion.forecast),
  };
}

function packet(s, src, dst, arrival, kind, returnAt = null, replyTo = null) {
  const { id, name, mass, coverage, irExcess, activity, plannerMode, forecast } = src;
  const payload = structuredClone({
    id,
    name,
    mass,
    coverage,
    irExcess,
    activity,
    plannerMode,
    forecast,
    replyTo,
  });
  s.transmissions.push({
    id: s.transmissions.length + 1,
    kind,
    from: id,
    to: dst.id,
    emittedAt: s.year,
    arriveAt: arrival,
    distGly: src.comovingDistGly || dst.comovingDistGly,
    returnAt,
    canReturn: returnAt !== null,
    isReply: kind === 'reply',
    delivered: false,
    payload,
  });
}

// A region outside the resolved star cluster is a coarse, independent sample.
// Its fuel supply depends on overdensity and integrated cosmic star formation.
// Yield, development cost and the existence of other observers are hypotheses.
function settle(s, r, dt) {
  if (r.plannerMode !== 'none') return;
  if (r.id === 7) {
    if (!s.nodes.some((n) => n.alive)) return;
  } else {
    if (!s.options.origin || !s.options.selfModel || !s.options.zYield || s.options.external === false)
      return;
    const stars = s.cosmos.sfr * r.mass * s.options.zYield;
    r.metals = (r.metals || 0) + dt * stars;
    r.development = (r.development || 0) + dt * clamp((r.metals - 0.12) * 2);
    if (
      rand(s.seed, r.id, 999) > clamp(r.mass * 0.42) ||
      r.metals < 0.48 ||
      r.development < 2.4 + rand(s.seed, r.id, 414) * 6
    )
      return;
  }
  r.autonomous = !s.options.centralized;
  r.plannerMode = r.autonomous ? 'autonomous' : 'centralized';
  r.hubAlive = !s.flags.killHub;
  r.bornAt = s.year;
  r.activity = 0.25;
  r.originId = r.id;
  r.coverage = 0.062;
  r.energy = 0;
  r.irExcess = 0.062;
  r.charge = 0;
  recordRegionObservation(r, r, s.year, s);
}
function stepCosmicMantling(s) {
  const home = s.regions[7],
    dt = s.dt / Gyr;
  if (s.year < 1e8) return;
  for (const r of s.regions) settle(s, r, dt);
  for (const tr of s.transmissions) {
    if (tr.delivered || s.year < tr.arriveAt) continue;
    tr.delivered = true;
    const dst = s.regions[tr.to];
    if (!dst.activity) continue;
    recordRegionObservation(dst, tr.payload, tr.emittedAt, s);
    if (tr.kind === 'beacon') continue;
    if (dst.autonomous && tr.canReturn && !s.flags.quiet)
      packet(s, dst, home, tr.returnAt, 'reply', null, tr.id);
    recordEvent(
      s,
      tr.isReply ? 'reply' : 'arrival',
      tr.isReply ? 'A reply from ' + tr.payload.name : 'Signal received at ' + dst.name,
      'The message describes the sky ' + ((s.year - tr.emittedAt) / Gyr).toFixed(2) + ' billion years ago.',
      'region:' + dst.id,
      { scale: 'cosmic', region: dst.id },
    );
  }
  const active = s.regions.filter((r) => r.activity > 0);
  if (home.activity && active.some((r) => r !== home && r.autonomous))
    onceEvent(
      s,
      'plurality',
      'Independent observers',
      'Other regions have their own sources of power. Light from them takes time to reach this one.',
      'region:7',
      { scale: 'cosmic', region: 7, parent: firstEvent(s, 'collector')?.id },
    );
  for (const r of active) {
    expand(s, r);
    if (!r.population.active) {
      r.forecast = null;
      r.irExcess = 0;
      r.activity = 0;
      continue;
    }
    if (!r.autonomous && (s.flags.killHub || s.year - r.bornAt > 4 * Gyr)) {
      r.hubAlive = false;
      r.forecast = null;
      if (r === home)
        onceEvent(
          s,
          'hub_lost',
          'Control link lost',
          'The collectors still radiate. Construction has stopped.',
          'region:7',
          { region: 7 },
        );
      continue;
    }
    if (r.bornAt === s.year) continue;
    r.energy += dt * r.mass * (0.15 + r.coverage);
    r.activity = clamp(0.25 + r.coverage);
    if (!r.autonomous) {
      r.coverage = clamp(r.coverage + dt * 0.055, 0, 0.74);
      r.irExcess = r.coverage * r.litFraction;
      continue;
    }
    // Choose between an additional band and listening. Measure its actual
    // thermal emission in a later observation, then revise the next allocation.
    const reports = Object.values(r.observations).filter((o) => o.sourceId !== r.id);
    const other = reports.sort((a, b) => b.emittedYear - a.emittedYear)[0];
    const target = 0.32 + 0.38 * (other?.coverage ?? 0);
    const need = target - r.irExcess;
    if (r.pending && r.pending.year < s.year) {
      const delta = r.irExcess - r.pending.ir;
      if (
        delta > 0 &&
        r.pending.source != null &&
        r.coverage >= r.pending.target &&
        r.irExcess >= r.pending.expected
      ) {
        r.feedbackCycles.push({
          observedFrom: r.pending.source,
          observedYear: r.pending.observed,
          previousAction: 'build',
          revisedAction: 'listen',
          deltaCoverage: delta,
          revisedAt: s.year,
        });
        r.lastRevision++;
        onceEvent(
          s,
          'mantle_feedback',
          'Collector output measured',
          r.name + ' diverted power to receivers after measuring the heat from its new band.',
          'region:' + r.id,
          { silent: true, region: r.id },
        );
      }
      r.pending = null;
    }
    const build = r.coverage < target && need > 0.000001 && r.energy >= 0.12 && !s.flags.hold;
    r.forecast = {
      kind: 'cosmic_plan',
      emitterId: r.id,
      fromId: r.id,
      targetA: r.neighbors[0],
      targetB: r.neighbors[1],
      chosen: build ? 'A' : 'B',
      target,
      phase: clamp(r.energy / 0.12),
    };
    if (build) {
      r.energy -= 0.12;
      r.pending = {
        year: s.year,
        ir: r.irExcess,
        source: other?.sourceId,
        observed: other?.emittedYear,
        target,
        expected: target * r.litFraction,
      };
      r.coverage = clamp(r.coverage + 0.052 * (1 - r.coverage), 0, 0.82);
      r.irExcess = r.coverage * r.litFraction;
    }
    r.irExcess = r.coverage * r.litFraction;
    if (s.flags.quiet) continue;
    if (r !== home) {
      if (!r.lastBeacon || s.year - r.lastBeacon > 6 * Gyr) {
        const at = photonArrivalTime(s.year, r.comovingDistGly);
        if (at) packet(s, r, home, at, 'beacon');
        r.lastBeacon = s.year;
      }
      continue;
    }
    if (!s.deliveries.length) continue;
    const diverted = Math.min(r.energy, dt * 0.084);
    r.energy -= diverted;
    r.charge += diverted;
    if (r.charge < 0.65) continue;
    const near = roundTripAnalysis(s.year, 6),
      far = roundTripAnalysis(s.year, 9);
    const rt = s.flags.preferFar ? far : near,
      dst = s.regions[s.flags.preferFar ? 13 : 10];
    if (!near.canArrive) continue;
    r.forecast = {
      kind: 'cosmic_reply',
      fromId: 7,
      emitterId: 7,
      nearId: 10,
      farId: 13,
      chosen: s.flags.preferFar ? 'far_one_way' : 'near_reply',
      near,
      far,
      horizonGly: near.horizonGly,
    };
    if (r.charge < 0.9 || !rt.canArrive) continue;
    packet(s, r, dst, rt.arriveAt, 'survey', rt.replyAt);
    r.charge -= 0.9;
    recordEvent(
      s,
      rt.canReturn ? 'transmission' : 'one_way',
      'Signal sent to ' + dst.name,
      rt.distGly +
        ' billion light-years comoving. ' +
        (rt.canReturn
          ? 'Earliest reply in ' + (rt.roundTripYears / Gyr).toFixed(1) + ' billion years.'
          : 'Expansion prevents a reply.'),
      'region:7',
      { region: 7, parent: firstEvent(s, 'collector')?.id },
    );
  }
}

function evaluateMantle(s) {
  const activeRegions = s.regions.filter((r) => r.activity > 0.05);
  const autonomousRegions = activeRegions.filter((r) => r.plannerMode === 'autonomous');
  const maxIr = activeRegions.reduce((mx, r) => Math.max(mx, r.irExcess), 0);
  const meanCoverage =
    activeRegions.length > 0
      ? activeRegions.reduce((sum, r) => sum + r.coverage, 0) / activeRegions.length
      : 0;
  // 1. Scale: measurable coarse spectral shift vs matched no-construction counterfactual (irExcess = 0)
  const scaleEarned = activeRegions.length >= 2 && meanCoverage >= 0.12 && maxIr >= 0.15;

  const pluralityEarned = autonomousRegions.filter((r) => r.autonomous).length >= 2;
  // 3. Feedback: >= 1 completed observe -> alt -> action -> external change -> measure -> revise loop
  const feedbackCount = autonomousRegions.reduce((sum, r) => sum + r.feedbackCycles.length, 0);
  const feedbackEarned = feedbackCount >= 1;
  // 4. Perspective: >= 1 autonomous region with partial light-cone observations AND active forecast
  const perspectiveEarned = autonomousRegions.some(
    (r) => Object.keys(r.observations).length >= 2 && r.forecast !== null,
  );
  return {
    scale: { earned: scaleEarned, activeRegions: activeRegions.length, meanCoverage, maxIr },
    plurality: { earned: pluralityEarned, autonomousCount: autonomousRegions.length },
    feedback: { earned: feedbackEarned, cycles: feedbackCount },
    perspective: {
      earned: perspectiveEarned,
      observers: autonomousRegions.filter((r) => Object.keys(r.observations).length >= 2).length,
    },
    deadCenter:
      activeRegions.length >= 2 &&
      autonomousRegions.length === 0 &&
      activeRegions.some((r) => r.plannerMode === 'centralized' && !r.hubAlive),
    allEarned: scaleEarned && pluralityEarned && feedbackEarned && perspectiveEarned,
  };
}

module.exports = {
  SHIP_SPEED,
  LOCAL_LAUNCH_COST,
  updateCollectorBand,
  observedSpectrum,
  stepLocalInterstellar,
  recordRegionObservation,
  stepCosmicMantling,
  evaluateMantle,
};
