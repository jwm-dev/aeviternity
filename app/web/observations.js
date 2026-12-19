const clockMarks = [
  180 / 31557600,
  380000,
  100e6,
  600e6,
  NOW - 4.6e9,
  NOW - 4.4e9,
  NOW - 3.5e9,
  NOW - 2.4e9,
  NOW - 540e6,
  NOW - 12000,
  NOW - 70,
  NOW,
];
const observations = [
  [
    'The hot beginning',
    'Expansion',
    'Cosmology',
    'Everywhere in space, a hot plasma cools as distances grow. Within minutes, light nuclei form. Much later, a little of this matter will be able to remember.',
    'Where does the clock begin?',
    'The clock begins three minutes into the hot Big Bang. What preceded it remains an open question. The glowing field is a magnified patch of plasma. The universe has no identified central point from which matter flew outward.',
    'From the expansion rate, integrate the time needed for each small change in cosmic scale. Radiation temperature falls roughly in inverse proportion to that scale. The earliest estimates are approximate because the calculation holds the radiation content fixed.',
  ],
  [
    'Light breaks free',
    'Recombination',
    'Cosmology',
    'As nuclei capture electrons, the fog thins. Photons travel across expanding space. We still receive this light as the cosmic microwave background.',
    'Read the oldest light',
    'The speckles show a synthetic field with exaggerated contrast. They are not an observational map. Around 380,000 years after the hot Big Bang, the universe became transparent to much of the radiation.',
    'The temperature here belongs to the background radiation. It is not the temperature of later gas, stars or planets. The same expansion calculation continues across the entire history.',
  ],
  [
    'The first stars',
    'Gravitational collapse',
    'Cosmology',
    'Dense pockets of mostly hydrogen and helium collapse. Gravity heats their cores until fusion ignites. We do not know the date of the first ignition.',
    'How many stars formed?',
    'The points illustrate the onset of star formation. The calculation estimates a mean birth rate by mass across a large volume of space. It does not resolve individual clouds.',
    'The fitted star formation curve is especially uncertain this early. We extrapolate above redshift 8 and taper it to zero by redshift 25. The absence of plotted births before then is a modeling boundary.',
  ],
  [
    'A galaxy takes shape',
    'Stellar evolution',
    'Cosmology',
    'Stars forge carbon and oxygen. Stellar winds and explosions return some of those elements to the gas. New generations inherit the material of older ones.',
    'Follow the material',
    'The spiral is an illustration of a mature galaxy. Its rotation is visual. The mass counter integrates a cosmic mean rate, in solar masses per comoving cubic megaparsec. The volume expands with the universe.',
    'This counts all mass that entered newly formed stars, including matter later recycled. It cannot identify which stars supplied the atoms in a particular planet.',
  ],
  [
    'The Sun inherits',
    'Planet formation',
    'Solar history',
    'A cloud enriched by generations of stars collapses into a rotating disk. Most of its mass gathers in the Sun. Grains in the disk collide and build larger bodies.',
    'From dust to planets',
    'We have turned toward our own Solar System. Its formation about 4.6 billion years ago is an empirical anchor. This history does not predict a Solar System from the average cosmic density.',
    'The diagram compresses orbital size and speed. The expanding universe is still visible in the background temperature. Gravity holds the Solar System together locally.',
  ],
  [
    'A cooling world',
    'The young Earth',
    'Earth history',
    'A rocky surface cools. Water collects in basins. Chemistry has sources of energy, liquid water and time. How any of it first became capable of heredity remains unresolved.',
    'Where does life begin?',
    'The next view starts with replicating organisms already present. The oldest widely accepted evidence is a minimum age for life. A first fossil and a first organism need not coincide.',
    'The planet is illustrative. The field of cells is a local experiment conditioned on life existing. No threshold for water or temperature turns nonliving chemicals into organisms.',
  ],
  [
    'Life copies itself',
    'Inheritance',
    'Local model',
    'A cell takes up nutrients. Its descendants compete with their neighbors for space. The first durable memory in this view is the ability to make another copy.',
    'Inspect the microbial mat',
    'The model begins with six replicators in three inherited metabolic types on a 76 × 54 grid. A surviving neighbor may colonize an empty cell. Consumption, light, local nutrient diffusion and stochastic mortality determine what persists.',
    'The camera crops the grid. Counts cover the whole grid. The local time steps are an illustration of competition, not a billion-year microbial forecast.',
  ],
  [
    'Breath changes stone',
    'Atmospheric oxygen',
    'Local model',
    'Photosynthetic organisms release oxygen. For a long time, chemical reactions consume it. Eventually oxygen accumulates and changes the conditions faced by every other lineage.',
    'Read the oxygen budget',
    'The Great Oxidation Event around 2.4 billion years ago anchors this view. In the experiment the green-yellow type produces a reactive byproduct. Production competes with a sink and proportional loss.',
    'This running stock is dimensionless. It is not a measured oxygen concentration. The model omits ocean circulation, weathering feedbacks, multicellularity and many other processes.',
  ],
  [
    'A world felt from within',
    'Animal perception',
    'Local model',
    'Some animals can feel. No fossil tells us the first moment a world was experienced from within. Here you can watch a simpler, observable process. A grazer senses nearby forage and pays to reach it.',
    'Observe a living lineage',
    'This island is a modern ecological analogy. Its invented grazers are not ancestral animals. Select a grazer to inspect its energy and inheritance. Inherited coat insulation affects temperature costs. Forage responds to rain, runoff, consumption and heat.',
    'Sensing a gradient is not evidence of awareness. The island tests a survival mechanism. It cannot determine which organisms have subjective experiences.',
  ],
  [
    'Memory between people',
    'Cultivation & settlement',
    'Local model',
    'Planting changes the landscape. Storing food lets one harvest feed a later season. Exchange ties the fate of one settlement to the fortunes of others.',
    'Inspect food and exchange',
    'Early agriculture around 12,000 years ago is a historical reference. The calculation gives 28 settlements a harvest linked to the island’s food productivity. Stored food decays and is depleted by households. Nearby settlements can send surplus to those in shortage.',
    'These are assumed farming communities. The model does not derive the invention of farming, governance or language. Counts are toy households, not estimates of human population.',
  ],
  [
    'A machine learns',
    'Artificial intelligence',
    'Live calculation',
    'People build machines that can revise a prediction when it proves wrong. This one learns the rhythm of rain from the island. It can surprise us. Can anything surprise it?',
    'What did it actually learn?',
    'The Dartmouth workshop of 1956 is a landmark in the history of AI. Here a logistic model starts with six zero weights. At each step it predicts whether next-step rain will exceed 0.13 model units. Only then does it see the result and adjust its weights.',
    'The comparison predicts that the last wet or dry state will repeat. Neither prediction accuracy nor a self-description establishes artificial sentience. Whether a machine can have experience remains an open question.',
  ],
  [
    'A garden in transit',
    'A possible future',
    'Hypothesis',
    'Suppose we can build habitats that maintain a small ecology and copy their machinery. A forecast trained on one island now helps ration water. Each crossing costs energy and centuries of travel.',
    'Account for the crossing',
    'The clock now measures years after a hypothetical first habitat. No date of invention is assumed. The map uses a synthetic neighborhood. The central garden is an engineered orbital habitat, not all life on Earth.',
    'A one-million-kilogram payload cruises at 0.5% of light speed. At 40% efficiency, acceleration and braking alone cost about 5,617 petajoules. The model leaves out shielding, propellant and many other real constraints. It assumes local construction is feasible.',
  ],
  [
    'The mantle',
    'Interdependence',
    'Hypothesis',
    'Light feeds a garden. The garden supplies the work that keeps its machines alive. The machines tend the water that keeps the garden alive. Across the dark, this circle can begin again.',
    'What does the mantle mean?',
    'Each flower is one living habitat. Threads mark journeys that successfully founded a habitat. A small gold ring marks the origin whether or not it is still alive. Select any star to see what reached it.',
    'The mantle is a metaphor for matter taking responsibility for the conditions that sustain life. The model measures persistence, not cosmic consciousness. No carrier lasts by decree. An empty system is an allowed outcome.',
  ],
];
const obsCount = observations.length;
const number = (n) => Math.round(n).toLocaleString('en-US');
const sci = (n) =>
  n === 0
    ? '0'
    : n >= 0.01 && n < 10000
      ? Number(n.toPrecision(3)).toLocaleString('en-US')
      : n.toExponential(2).replace('e+', 'e');
const years = (n) =>
  n >= 1e9
    ? (n / 1e9).toFixed(2) + ' billion years'
    : n >= 1e6
      ? (n / 1e6).toFixed(1) + ' million years'
      : n >= 1
        ? number(n) + ' years'
        : n * 525960 >= 1440
          ? number(n * 365.25) + ' days'
          : number(n * 525960) + ' min';
function observation(pos) {
  const i = Math.min(obsCount - 1, Math.floor(pos)),
    v = sat(pos - i),
    o = observations[i];
  const limit = network.frames.at(-1).k;
  const handoff = network.arrivals[1]?.step ?? limit;
  const f =
    i === 11 ? Math.floor(handoff * v) : i === 12 ? handoff + Math.round((limit - handoff) * v) : 0;
  const start = clockMarks[i],
    end = clockMarks[i + 1];
  let t =
    i >= 11
      ? NOW
      : i < 3
        ? start * (end / start) ** v
        : i === 8 || i === 9
          ? NOW - (NOW - start) * ((NOW - end) / (NOW - start)) ** v
          : start + (end - start) * v;
  const c = cosmos(t);
  const clock =
    i < 4
      ? years(t) + ' after the Big Bang'
      : i < 10
        ? years(NOW - t) + ' ago'
        : i === 10
          ? String(1956 + Math.floor(70 * v)) + ' CE'
          : number(f * DT) + ' years after founding';
  const bucket = pool[Math.round(84 * (i === 7 ? 1 + v : v))],
    idx = Math.floor(479 * sat((pos - 8) / 2.75)),
    w = surveys[idx],
    town = villages[idx],
    g = network.frames.findLast((row) => row.k <= f);
  let stats, plot, axis;
  if (i <= 1) {
    stats = [
      ['Radiation', sci(c.T) + ' K'],
      ['Scale today', '1 / ' + number(1 / c.a)],
      ['Redshift', sci(c.z)],
    ];
    plot = (p) => Math.log10(cosmos(start * (end / start) ** p).T);
    axis = 'Cooling · log K';
  } else if (i < 4) {
    stats = [
      ['Birth rate', sci(c.rate)],
      ['Mass formed', sci(c.formed) + ' M☉'],
      ['Redshift', sci(c.z)],
    ];
    plot = (p) => cosmos(start + (end - start) * p).rate;
    axis = 'Stellar birth rate';
  } else if (i < 6) {
    stats = [
      ['Cosmic age', (t / 1e9).toFixed(2) + ' Gyr'],
      ['Background', c.T.toFixed(2) + ' K'],
      ['Solar age', number(Math.max(0, t - (NOW - 4.6e9)) / 1e6) + ' Myr'],
    ];
    plot = (p) => cosmos(start + (end - start) * p).T;
    axis = 'Background · K';
  } else if (i < 8) {
    stats = [
      ['Living cells', number(bucket.pop)],
      ['Producers', number(bucket.counts[3])],
      ['Byproduct', bucket.oxygen.toFixed(3)],
    ];
    plot = (p) => pool[Math.round(p * 84 + (i === 7 ? 84 : 0))].pop;
    axis = 'Microbial census';
  } else if (i === 8) {
    stats = [
      ['Grazers', w.q.n],
      ['Families', w.q.roots],
      ['Mean insulation', w.q.coat === null ? '—' : number(w.q.coat * 100) + '%'],
    ];
    plot = (p) => surveys[Math.round(479 * p)].q.n;
    axis = 'Grazers · 20 local years';
  } else if (i === 9) {
    stats = [
      ['Households', town.pop],
      ['Stored food', number(town.stored)],
      ['Food shared', town.trade.toFixed(1)],
    ];
    plot = (p) => villages[Math.round(479 * p)].pop;
    axis = 'Model households';
  } else if (i === 10) {
    stats = [
      ['Forecasts', idx],
      ['Learner', idx ? number((w.correct / idx) * 100) + '%' : '—'],
      ['Repeat last', idx ? number((w.naive / idx) * 100) + '%' : '—'],
    ];
    plot = (p) => surveys[Math.round(p * 479)].prob;
    axis = 'Predicted wet chance';
  } else {
    stats = [
      ['Habitats', g.states.length],
      ['In flight', g.flights.length],
      ['Farthest alive', g.maxDist.toFixed(1) + ' ly'],
    ];
    plot = (p) => network.frames[Math.round(p * (network.frames.length - 1))].states.length;
    axis = 'Living habitats';
  }
  return { i, v, o, f, c, clock, bucket, idx, w, town, g, stats, plot, axis };
}
