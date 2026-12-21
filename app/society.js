const { GRID_W, clamp, rand, gridDist, recordEvent, firstEvent, onceEvent } = require('./core');

const PAYLOAD_BUDGET = 12;
const PAYLOAD_COSTS = { process: 4, fab: 5, fullArchive: 6, compactArchive: 2, terminal: 2 };
const COPY_LOADOUTS = {
  independent: {
    id: 'independent',
    label: 'Process + fabrication + compact history',
    mass: PAYLOAD_COSTS.process + PAYLOAD_COSTS.fab + PAYLOAD_COSTS.compactArchive, // 11
    hasFab: true,
    hasFullArchive: false,
    hasCompactArchive: true,
    hasTerminal: false,
  },
  archived: {
    id: 'archived',
    label: 'Process + full archive + optical terminal',
    mass: PAYLOAD_COSTS.process + PAYLOAD_COSTS.fullArchive + PAYLOAD_COSTS.terminal, // 12
    hasFab: false,
    hasFullArchive: true,
    hasCompactArchive: false,
    hasTerminal: true,
  },
  builder: {
    id: 'builder',
    label: 'Process + fabrication + optical terminal',
    mass: PAYLOAD_COSTS.process + PAYLOAD_COSTS.fab + PAYLOAD_COSTS.terminal, // 11
    hasFab: true,
    hasFullArchive: false,
    hasCompactArchive: false,
    hasTerminal: true,
  },
  wait: {
    id: 'wait',
    label: 'Wait for newer destination observation',
    mass: 0,
    hasFab: false,
    hasFullArchive: false,
    hasCompactArchive: false,
    hasTerminal: false,
  },
};

function prequentialTrain(machine, row) {
  const { x, y, prev } = row;
  const w = machine.weights;
  const est = clamp(
    w.reduce((sum, v, i) => sum + v * x[i], 0),
    -0.6,
    0.6,
  );

  machine.error += Math.abs(y - est);
  machine.naive += Math.abs(y - prev);
  machine.n++;
  if (machine.arch.worldModel) {
    for (let k = 0; k < x.length; k++) w[k] += 0.16 * (y - est) * x[k];
  }
  machine.lastForecast = est;
  return est;
}

function initSettlements(s, w) {
  const westI = 35 * GRID_W + 30;
  const eastI = 32 * GRID_W + 64;
  const northI = 21 * GRID_W + 50;
  w.towns = [
    {
      id: 0,
      name: 'West Workshop',
      style: 'basin',
      i: westI,
      families: 4,
      food: 8,
      tools: 2,
      ore: 2,
      procedures: ['V', 'G', 'D'], // valve, tide gauge, decoder
      materialWindows: [2, 3],
      storedMaterial: 0,
      convention: { open_water: 'blue-arc', flood: 'low-mark' },
      combinedApparatus: false,
      contact: 1,
    },
    {
      id: 1,
      name: 'East Workshop',
      style: 'coastal',
      i: eastI,
      families: 4,
      food: 8,
      tools: 2,
      ore: 2,
      procedures: ['P', 'D'], // pressure vessel, decoder
      materialWindows: [1, 2],
      storedMaterial: 0,
      convention: { open_water: 'blue-arc', flood: 'low-mark' },
      combinedApparatus: false,
      contact: 1,
    },
    {
      id: 2,
      name: 'North Ford',
      style: 'migratory',
      i: northI,
      families: 3,
      food: 7,
      tools: 1.5,
      ore: 1,
      procedures: ['G'],
      materialWindows: [1, 2, 3],
      storedMaterial: 0,
      convention: { open_water: 'blue-arc', flood: 'low-mark' },
      combinedApparatus: false,
      contact: 1,
    },
  ];
  w.travelers = [
    {
      id: 1,
      name: 'Route Specialist',
      period: 1,
      x: 47,
      y: 33,
      location: 'crossing',
      known: [],
      plan: s.flags.travelerWestFirst ? 'west_first' : 'east_first',
      completed: false,
      failed: false,
    },
  ];
  w.monuments = [{ id: 1, i: westI + 2, kind: 'gauge_stone', encodes: 'G', intact: true }];
  recordEvent(
    s,
    'village',
    'Permanent settlements',
    'A visitor knows how to reach both workshops. Each workshop knows half the design.',
    'world:' + w.sysId,
    {
      parent: firstEvent(s, 'teach', w.sysId)?.id || firstEvent(s, 'sense', w.sysId)?.id,
      scale: 'surface',
      worldId: w.sysId,
    },
  );
}

function evaluateWorkshopItinerary(order, eastStored = false) {
  // West has V, material in periods [2, 3]. East has P, material in periods [1, 2].
  // Traveler starts blank in period 1, learns on visit 1, demonstrates on visit 2,
  // testing begins the period after demonstration.
  if (order === 'east_first') {
    return { order, target: 'West Workshop', learned: 'P', periodTested: 3, success: true, eastStored };
  }

  return {
    order,
    target: 'East Workshop',
    learned: 'V',
    periodTested: eastStored ? 3 : null,
    success: Boolean(eastStored),
    eastStored,
  };
}

// Attempt to reconstruct a procedure from a physical monument/archive.

function readMonument(w, monument) {
  if (!monument?.intact) return { ok: false, reason: 'Monument damaged' };
  const hasDecoder = w.decoderAlive && w.towns.some((t) => t.families > 0 && t.procedures.includes('D'));
  if (!hasDecoder) return { ok: false, reason: 'No living reader carries the decoding convention' };
  return { ok: true, procedure: monument.encodes };
}

function stepSociety(s, w, pl, m) {
  // Require enough foraging memory & forest biomass before settlements arise.
  if (!w.towns.length) {
    if (w.memoryCount >= 4 && w.insight >= 2 && w.biomass > 95 && !s.flags.sterile && !s.flags.noSociety) {
      initSettlements(s, w);
    }
    return;
  }

  // Test convention alignment (changing meaning at receiver causes silent disagreement!).
  if (s.flags.conventionShift && w.towns[1]) {
    w.towns[1].convention.open_water = 'reed-mark';
  }
  const refAligned =
    w.towns[0] && w.towns[1] && w.towns[0].convention.open_water === w.towns[1].convention.open_water;
  if (!refAligned && !s.flags.disagreementLogged) {
    s.flags.disagreementLogged = true;
    onceEvent(
      s,
      'disagreement',
      'A signal loses its shared referent',
      'Two groups transmit the same token with different meanings. Coordinated work stalls.',
      'world:' + w.sysId,
      { parent: firstEvent(s, 'village', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
    );
  }

  if (s.flags.eastStore && w.towns[1] && !w.towns[1].storedMaterial && w.towns[1].food > 2) {
    w.towns[1].food -= 2;
    w.towns[1].storedMaterial = 1;
  }

  for (const tr of w.travelers) {
    if (tr.completed || tr.failed) continue;
    const order = tr.period === 1 ? (s.flags.travelerWestFirst ? 'west_first' : 'east_first') : tr.plan;
    tr.plan = order;
    if (tr.period === 1) {
      if (order === 'east_first') {
        tr.location = 'east';
        tr.x = 61;
        tr.y = 32;
        if (!tr.known.includes('P')) tr.known.push('P');
      } else {
        tr.location = 'west';
        tr.x = 33;
        tr.y = 35;
        if (!tr.known.includes('V')) tr.known.push('V');
      }
      tr.period = 2;
    } else if (tr.period === 2) {
      if (order === 'east_first') {
        tr.location = 'west';
        tr.x = 34;
        tr.y = 35;
        if (w.towns[0] && !w.towns[0].procedures.includes('P')) {
          w.towns[0].procedures.push('P');
        }
      } else {
        tr.location = 'east';
        tr.x = 60;
        tr.y = 32;
        if (w.towns[1] && !w.towns[1].procedures.includes('V')) {
          w.towns[1].procedures.push('V');
        }
      }
      tr.period = 3;
    } else {
      const check = evaluateWorkshopItinerary(order, Boolean(w.towns[1]?.storedMaterial));
      if (check.success && !s.flags.isolated) {
        tr.completed = true;
        const idx = order === 'east_first' ? 0 : 1;
        if (w.towns[idx]) {
          w.towns[idx].combinedApparatus = true;
          w.towns[idx].tools += 3.5;
        }
        onceEvent(
          s,
          'invention',
          'Mechanical engineering',
          order === 'east_first'
            ? 'The visitor brought a pump design to the valve maker while the metal was still available.'
            : 'With metal in storage, the pump maker could test the new valve.',
          'world:' + w.sysId,
          { parent: firstEvent(s, 'village', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
        );
      } else {
        tr.failed = true;
        onceEvent(
          s,
          'missed_window',
          'The material window closed',
          'The valve design reached the pump maker after the last metal was used.',
          'world:' + w.sysId,
          { parent: firstEvent(s, 'village', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
        );
      }
    }
  }

  // Update towns: food, tools, ore, archives, decoders.
  let pop = 0;
  for (const t of w.towns) {
    if (s.flags.loseDecoder) {
      t.procedures = t.procedures.filter((p) => p !== 'D');
      w.decoderAlive = false;
    }
    const local = [t.i, ...m.neighbors[t.i]];
    let harvest = 0;
    for (const j of local) {
      const c = Math.min(w.forest[j] || 0, 0.14);
      if (c > 0) w.forest[j] -= c;
      harvest += c * 8.5;
    }
    const flood = Math.abs(w.tide) > 0.3;
    const predicted = w.machines[0]?.online && w.machines[0].error < w.machines[0].naive;
    t.food = Math.max(
      0,
      t.food * 0.94 + harvest * (flood && !predicted ? 0.5 : 1.0) + 1.2 - t.families * 0.25,
    );
    if (t.food > 8 && t.families < 14) {
      t.food -= 2.5;
      t.families++;
    }
    if (t.food < 0.4) t.families = Math.max(0, t.families - 1);
    if (t.food > 2.2) {
      t.food -= 0.5;
      t.tools += (t.combinedApparatus ? 0.95 : 0.48) * (refAligned ? 1.0 : 0.45);
      if (t.tools > 1.8 && w.stock > 0) {
        t.ore++;
        w.stock--;
        s.ledger.mined++;
      }
    }
    t.contact = s.flags.isolated
      ? 0
      : w.towns.filter((b) => b !== t && b.families > 0 && gridDist(t.i, b.i) < 42).length;
    pop += t.families;
  }
  w.towns = w.towns.filter((t) => t.families > 0);
  w.population = pop;

  if (w.towns.some((t) => t.procedures.includes('G') && t.tools >= 2.2) && !s.flags.archiveLost) {
    const row = {
      x: [1, Math.sin(w.round * 0.72), Math.cos(w.round * 0.72), s.flags.closed ? 1 : 0],
      y: s.flags.closed ? -0.22 + 0.06 * Math.sin(w.round * 0.14) : w.tide,
      prev: w.archive.at(-1)?.y || 0,
      year: s.year,
    };
    w.archive.push(row);
    if (w.archive.length > 64) w.archive.shift();
    if (!firstEvent(s, 'archive', w.sysId)) {
      recordEvent(
        s,
        'archive',
        'Written records',
        'Observations are inscribed outside living memory. Reading them still needs a decoder.',
        'world:' + w.sysId,
        { parent: firstEvent(s, 'village', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
      );
    }
  }

  const industrial = w.towns.filter((t) => t.tools > 3.2 && t.families >= 2);
  if (industrial.length && !s.flags.noIndustry) {
    const fuel = s.flags.solar ? 0 : Math.min(0.003 * industrial.length, w.carbon);
    w.carbon -= fuel;
    pl.air += fuel;
    w.array = w.array + Math.min(0.28, industrial.length * 0.09) * (s.flags.solar ? 1.4 : 1.0);
    const gained = fuel * 160 + Math.min(8, w.array) * (1 - w.ash) * (1 - pl.ice);
    w.power += gained;
    s.ledger.work += gained;
    onceEvent(
      s,
      'industry',
      'Instruments draw steady power',
      'Collectors and stored carbon supply energy to workshops and sensors.',
      'world:' + w.sysId,
      {
        parent: firstEvent(s, 'archive', w.sysId)?.id || firstEvent(s, 'village', w.sysId)?.id,
        scale: 'surface',
        worldId: w.sysId,
      },
    );
  }

  const row = {
    x: [1, Math.sin(w.round * 0.72), Math.cos(w.round * 0.72), s.flags.closed ? 1 : 0],
    y: s.flags.closed ? -0.22 + 0.06 * Math.sin(w.round * 0.14) : w.tide,
    prev: w.archive.at(-1)?.y || 0,
  };
  if (w.power >= 5 && w.archive.length >= 4 && !w.machines.length && !s.flags.archiveLost && w.decoderAlive) {
    w.power -= 5;
    s.ledger.spent += 5;
    const arch = {
      worldModel: s.options.worldModel !== false,
      recurrence: s.options.recurrence !== false,
      selfModel: s.options.selfModel !== false,
      persistence: s.options.persistence !== false,
    };
    const machine = {
      id: 1,
      name: 'Station Alpha',
      x: 49,
      y: 25,
      i: 25 * GRID_W + 49,
      built: s.year,
      online: true,
      weights: [0, 0, 0, 0],
      n: 0,
      error: 0,
      naive: 0,
      health: 1.0,
      wear: 0.04,
      repairs: 0,
      sensorTrust: { A: 0.9, B: 0.45 },
      arch,
      goals: ['calibrate_basin', 'measure_drift'],
      operatorsConnected: true,
      lastForecast: 0,
      forecast: null,
      memory: [],
    };
    for (const r of w.archive) prequentialTrain(machine, r);
    w.machines.push(machine);
    recordEvent(
      s,
      'machine',
      'Machine learning',
      'Each tide tests the forecast. The machine uses its error to adjust the next prediction.',
      'machine:' + w.sysId + ':1',
      { parent: firstEvent(s, 'archive', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
    );
  }

  for (const d of w.machines) {
    if (w.power < 0.3 || d.health <= 0) {
      d.online = false;
      d.forecast = null;
      continue;
    }
    d.online = true;
    w.power -= 0.3;
    s.ledger.spent += 0.3;
    if (d.operatorsConnected && !s.flags.archiveLost) {
      prequentialTrain(d, row);
    }

    const before = d.health;
    d.health = Math.max(0.05, d.health - 0.042 - 0.015 * w.ash);
    d.wear = d.wear * 0.78 + (before - d.health) * 0.22;
    const deferred = d.health - 7.0 * d.wear;
    const serviced = 1.0 - 7.0 * d.wear;
    if (d.arch.worldModel && d.arch.selfModel) {
      const repair = deferred < 0.45 && serviced > 0.45 && w.power >= 1.5;
      d.forecast = {
        kind: 'machine',
        emitterId: d.id,
        worldId: w.sysId,
        fromX: d.x,
        fromY: d.y,
        pathA: [
          [d.x + 2, d.y],
          [d.x + 6, d.y - 2],
          [d.x + 10, d.y - 1],
        ],
        pathB: [
          [d.x + 2, d.y + 1],
          [d.x + 6, d.y + 3],
          [d.x + 10, d.y + 2],
        ],
        chosen: repair ? 'service' : 'measure',
        deferred,
        serviced,
        sensorReliability: d.sensorTrust,
      };
      if (repair) {
        d.health = 1.0;
        d.repairs++;
        w.power -= 1.0;
        s.ledger.spent += 1.0;
        onceEvent(
          s,
          'self_model',
          'Autonomous maintenance',
          'The controller spent one unit of power to replace a worn part.',
          'machine:' + w.sysId + ':' + d.id,
          { parent: firstEvent(s, 'machine', w.sysId)?.id, scale: 'surface', worldId: w.sysId },
        );
      }
      if (d.arch.persistence && d.repairs >= 1) {
        const sensor = d.sensorTrust.B < 0.7 && w.power >= 0.5 ? 'B' : 'A';
        const reading = row.y + (rand(s.seed, w.sysId, w.round, 18) - 0.5) * (1 - d.health * 0.86);
        const error = Math.abs(reading - row.y);
        d.sensorTrust[sensor] = 0.76 * d.sensorTrust[sensor] + 0.24 * clamp(1 - error * 3);
        if (sensor === 'B') {
          w.power -= 0.5;
          s.ledger.spent += 0.5;
        }
        d.memory.push({ year: s.year, sensor, reading, error, trust: d.sensorTrust[sensor] });
        if (d.memory.length > 24) d.memory.shift();
      }
    } else {
      d.forecast = null;
    }
  }

  const autonomous = w.machines.find((m) => m.online && m.arch.persistence && m.repairs > 0);
  if (autonomous && autonomous.memory.length >= 2 && !firstEvent(s, 'inquiry', w.sysId)) {
    recordEvent(
      s,
      'inquiry',
      'Self-directed measurement',
      'The machine spends stored power to check the sensor it trusts least.',
      'machine:' + w.sysId + ':' + autonomous.id,
      {
        scale: 'surface',
        worldId: w.sysId,
        basis: 'Speculative model',
        parent: firstEvent(s, 'self_model', w.sysId)?.id,
      },
    );
  }

  const activeMachine = w.machines.find((mch) => mch.online && mch.repairs >= 1 && mch.arch.recurrence);
  if (activeMachine && w.power >= 20 && activeMachine.memory.length >= 4 && !w.stations.length) {
    w.power -= 10;
    s.ledger.spent += 10;
    const loadoutKey = s.flags.copyLoadout || 'archived';
    const loadout = COPY_LOADOUTS[loadoutKey] || COPY_LOADOUTS.archived;
    w.stations.push({
      id: 1,
      name: 'Orbital Ring 1',
      site: w.sysId,
      orbitPhase: 0,
      energy: 8,
      ore: 6,
      launched: false,
      loadout: loadout.id,
    });

    w.minds.push({
      id: 'M0',
      name: 'Origin Mind',
      site: w.sysId,
      location: 'orbital_station',
      born: s.year,
      lastSharedYear: s.year,
      divergedFrom: null,
      alive: true,
      loadout: 'full',
      hasFullArchive: true,
      hasTerminal: true,
      hasFab: true,
      weights: activeMachine.weights.slice(),
      memories: [{ year: s.year, event: 'ring_commissioned', site: w.sysId }],
      experienceCount: 1,
      independent: true,
      forecast: null,
    });
    onceEvent(
      s,
      'orbit',
      'Orbital manufacturing',
      'Solar collectors power an orbital factory above ' + w.planetName + '.',
      'station:' + w.sysId,
      {
        parent: firstEvent(s, 'self_model', w.sysId)?.id || firstEvent(s, 'machine', w.sysId)?.id,
        scale: 'orbital',
        worldId: w.sysId,
      },
    );
  }

  for (const st of w.stations) {
    st.orbitPhase = (st.orbitPhase + 0.08) % (Math.PI * 2);
    const transfer = Math.min(w.power, 2.2);
    w.power -= transfer;
    st.energy += transfer;
    if (!st.launched) s.flags.copyReady = st.energy >= 30;
    if (!st.launched && st.energy >= 30 && st.ore >= 1 && !s.flags.holdCopy) {
      const loadoutKey = s.flags.copyLoadout || 'archived';
      const spec = COPY_LOADOUTS[loadoutKey] || COPY_LOADOUTS.archived;
      if (spec.id === 'wait') continue;
      st.launched = true;
      st.energy -= 12;
      st.ore -= 1;
      const orig = w.minds[0];
      const copyId = 'M1';

      const copy = {
        id: copyId,
        name: 'Outbound Copy',
        site: w.sysId,
        location: 'transit',
        born: s.year,
        lastSharedYear: s.year,
        divergedFrom: orig.id,
        alive: true,
        loadout: spec.id,
        hasFullArchive: spec.hasFullArchive,
        hasTerminal: spec.hasTerminal,
        hasFab: spec.hasFab,
        weights: orig.weights.slice(),
        memories: spec.hasFullArchive
          ? structuredClone(orig.memories)
          : spec.hasCompactArchive
            ? [{ year: s.year, event: 'compact_origin_summary', site: w.sysId }]
            : [],
        experienceCount: spec.hasFullArchive ? orig.memories.length : 0,
        independent: spec.hasFab,
        forecast: null,
      };
      w.minds.push(copy);
      recordEvent(
        s,
        'copy',
        'The copy departs',
        'Payload ' +
          spec.mass +
          '/' +
          PAYLOAD_BUDGET +
          ' · ' +
          spec.label +
          '. Shared state ends at separation.',
        'mind:' + w.sysId + ':' + copyId,
        {
          parent: firstEvent(s, 'orbit', w.sysId)?.id,
          infoFrom: orig.id,
          scale: 'orbital',
          worldId: w.sysId,
        },
      );
    }
  }

  if (w.minds.length >= 2) {
    const m0 = w.minds[0];
    const m1 = w.minds[1];
    for (const agent of [m0, m1]) {
      const home = agent === m0;
      const years = s.year - m1.born;
      const flux = home ? 1 - pl.ice * 0.3 : 1 / (1 + years * 0.02) ** 2;
      const predicted = clamp(agent.weights[0]);
      agent.weights[0] += 0.4 * (flux - predicted);
      const energy = (agent.reserve ?? 2) + flux;
      const cost = home ? 0.6 : agent.hasFab ? 0.3 : 0.8;
      const act = energy + predicted > cost + 1;
      const options = home
        ? ['maintain ring', 'store power']
        : agent.hasFab
          ? ['fabricate', 'store power']
          : ['transmit', 'store power'];
      agent.reserve = Math.min(3, energy - (act ? cost : 0));
      agent.forecast = {
        kind: 'mind',
        emitterId: agent.id,
        chosen: options[act ? 0 : 1],
        options,
        predicted,
      };
      agent.memories.push({ year: s.year, flux, action: agent.forecast.chosen });
      agent.experienceCount++;
      if (agent.memories.length > 20) agent.memories.shift();
    }
    if (s.year - m1.lastSharedYear > 60) {
      onceEvent(
        s,
        'diverge',
        'Independent learning',
        'Last shared state ' +
          Math.round(s.year - m1.lastSharedYear) +
          ' yr ago. Neither mind shares live memory.',
        'mind:' + w.sysId + ':' + m1.id,
        { parent: firstEvent(s, 'copy', w.sysId)?.id, scale: 'orbital', worldId: w.sysId },
      );
    }
  }
}

module.exports = {
  PAYLOAD_BUDGET,
  PAYLOAD_COSTS,
  COPY_LOADOUTS,
  prequentialTrain,
  initSettlements,
  evaluateWorkshopItinerary,
  readMonument,
  stepSociety,
};
